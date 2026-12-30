import {
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAILS,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import {
  BusinessWorkspaceId,
  LeadRecord,
  LeadStatus,
  PaymentMethod,
  PaymentStatus,
  UserProfile,
  WorkspaceId,
} from '../types/crm';
import { generateSafeId, toCents } from './validation';

export async function ensureUserProfile(user: {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  try {
    const ref = doc(db, 'users', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as Partial<UserProfile>;
      return {
        uid: data.uid || user.uid,
        email: data.email || user.email || '',
        displayName: data.displayName || user.displayName || 'Team Member',
        role: data.role || 'EMPLOYEE',
        workspaces: Array.isArray(data.workspaces) ? data.workspaces : ['COMMON'],
        status: data.status || 'ACTIVE',
        designation: data.designation,
        department: data.department,
        phone: data.phone,
        joiningDate: data.joiningDate,
        timezone: data.timezone,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      };
    }

    const normalizedEmail = user.email?.toLowerCase() ?? '';
    const isBootstrap =
      user.emailVerified &&
      BOOTSTRAP_SUPER_ADMIN_EMAILS.some((e) => e.toLowerCase() === normalizedEmail);

    const profile: UserProfile = {
      uid: user.uid,
      email: user.email || '',
      displayName: user.displayName || user.email?.split('@')[0] || 'Team Member',
      role: isBootstrap ? 'SUPER_ADMIN' : 'EMPLOYEE',
      workspaces: isBootstrap ? ['UPSKILLS', 'NEXTGEN', 'COMMON'] : ['COMMON'],
      designation: isBootstrap ? 'Managing Director' : 'Associate',
      department: isBootstrap ? 'Executive' : 'Operations',
      status: 'ACTIVE',
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      joiningDate: new Date().toISOString().slice(0, 10),
    };

    await setDoc(ref, {
      ...profile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function logAudit(params: {
  workspaceId: WorkspaceId;
  actorId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}): Promise<void> {
  const id = generateSafeId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      workspaceId: params.workspaceId,
      actorId: params.actorId,
      actorName: params.actorName.slice(0, 120),
      action: params.action.slice(0, 80),
      entityType: params.entityType.slice(0, 80),
      entityId: params.entityId.slice(0, 128),
      summary: params.summary.slice(0, 600),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Audit log write skipped:', err);
  }
}

export async function createNotification(params: {
  workspaceId: WorkspaceId;
  userId: string;
  type: string;
  title: string;
  message: string;
  dedupeKey?: string;
}): Promise<void> {
  const id = params.dedupeKey
    ? `notif_${params.dedupeKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80)}`
    : generateSafeId('ntf');
  try {
    await setDoc(doc(db, 'notifications', id), {
      workspaceId: params.workspaceId,
      userId: params.userId,
      type: params.type.slice(0, 60),
      title: params.title.slice(0, 160),
      message: params.message.slice(0, 500),
      read: false,
      ...(params.dedupeKey ? { dedupeKey: params.dedupeKey.slice(0, 200) } : {}),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Notification creation skipped:', err);
  }
}

export async function updateLeadStatusWithConcurrency(params: {
  lead: LeadRecord;
  newStatus: LeadStatus;
  actor: UserProfile;
  note?: string;
}): Promise<void> {
  const { lead, newStatus, actor, note } = params;
  const leadRef = doc(db, 'leads', lead.id);
  const activityRef = doc(db, 'leadActivities', generateSafeId('act'));

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(leadRef);
      if (!snap.exists()) {
        throw new Error('Lead no longer exists.');
      }
      const current = snap.data() as LeadRecord;
      if (current.version !== lead.version) {
        throw new Error(
          'This lead was modified by another team member. Refresh and try again.',
        );
      }
      tx.update(leadRef, {
        status: newStatus,
        version: current.version + 1,
        updatedAt: serverTimestamp(),
      });
      tx.set(activityRef, {
        leadId: lead.id,
        workspaceId: lead.workspaceId,
        type: 'STATUS_CHANGE',
        summary: note
          ? `Status changed from ${current.status} to ${newStatus}: ${note}`.slice(0, 500)
          : `Status changed from ${current.status} to ${newStatus}`,
        fromStatus: current.status,
        toStatus: newStatus,
        ownerId: actor.uid,
        actorName: actor.displayName,
        createdAt: serverTimestamp(),
      });
    });

    await logAudit({
      workspaceId: lead.workspaceId,
      actorId: actor.uid,
      actorName: actor.displayName,
      action: 'LEAD_STATUS_UPDATED',
      entityType: 'Lead',
      entityId: lead.id,
      summary: `${lead.fullName}: ${lead.status} → ${newStatus}`,
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('modified by another')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.UPDATE, `leads/${lead.id}`);
  }
}

export async function convertLeadTransaction(params: {
  lead: LeadRecord;
  actor: UserProfile;
}): Promise<string> {
  const { lead, actor } = params;
  const lockId = `conv_${lead.id}`;
  const lockRef = doc(db, 'idempotencyKeys', lockId);
  const leadRef = doc(db, 'leads', lead.id);
  const contactId = generateSafeId('cnt');
  const contactRef = doc(db, 'contacts', contactId);
  const activityRef = doc(db, 'leadActivities', generateSafeId('act'));

  try {
    const resultContactId = await runTransaction(db, async (tx) => {
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists()) {
        const existingLock = lockSnap.data() as { targetId: string };
        return existingLock.targetId;
      }
      const leadSnap = await tx.get(leadRef);
      if (!leadSnap.exists()) throw new Error('Lead not found.');
      const current = leadSnap.data() as LeadRecord;

      tx.set(lockRef, {
        workspaceId: lead.workspaceId,
        scope: 'LEAD_CONVERSION',
        targetId: contactId,
        ownerId: actor.uid,
        createdAt: serverTimestamp(),
      });

      tx.set(contactRef, {
        workspaceId: lead.workspaceId,
        fullName: lead.fullName,
        mobile: lead.mobile,
        ...(lead.email ? { email: lead.email } : {}),
        ...(lead.organization ? { organization: lead.organization } : {}),
        ...(lead.city ? { city: lead.city } : {}),
        ...(lead.state ? { state: lead.state } : {}),
        type: lead.workspaceId === 'UPSKILLS' ? 'Student' : 'Client',
        sourceLeadId: lead.id,
        ...(lead.notes ? { notes: lead.notes } : {}),
        ...(typeof lead.lat === 'number' ? { lat: lead.lat } : {}),
        ...(typeof lead.lng === 'number' ? { lng: lead.lng } : {}),
        archived: false,
        ownerId: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(leadRef, {
        status: 'Converted',
        convertedContactId: contactId,
        version: current.version + 1,
        updatedAt: serverTimestamp(),
      });

      tx.set(activityRef, {
        leadId: lead.id,
        workspaceId: lead.workspaceId,
        type: 'CONVERTED',
        summary: `Converted lead to ${lead.workspaceId === 'UPSKILLS' ? 'Student' : 'Client'} contact`,
        fromStatus: current.status,
        toStatus: 'Converted',
        ownerId: actor.uid,
        actorName: actor.displayName,
        createdAt: serverTimestamp(),
      });

      return contactId;
    });

    await logAudit({
      workspaceId: lead.workspaceId,
      actorId: actor.uid,
      actorName: actor.displayName,
      action: 'LEAD_CONVERTED',
      entityType: 'Lead',
      entityId: lead.id,
      summary: `Converted ${lead.fullName} to contact ${resultContactId}`,
    });

    return resultContactId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `leads/${lead.id}`);
  }
}

export async function recordPaymentTransaction(params: {
  workspaceId: BusinessWorkspaceId;
  idempotencyKey: string;
  customerName: string;
  customerId?: string;
  relatedType?: 'COURSE' | 'PROJECT' | 'OTHER';
  relatedId?: string;
  relatedTitle?: string;
  entryType: 'PAYMENT' | 'REFUND' | 'ADJUSTMENT';
  amount: number;
  method: PaymentMethod;
  status: PaymentStatus;
  paymentDate: string;
  referenceNumber?: string;
  originalPaymentId?: string;
  notes?: string;
  actor: UserProfile;
}): Promise<{ paymentId: string; invoiceNumber: string; duplicate: boolean }> {
  const amountCents = toCents(params.amount);
  if (amountCents <= 0) throw new Error('Payment amount must be greater than zero.');

  const safeKey = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 100);
  const lockRef = doc(db, 'idempotencyKeys', `pay_${safeKey}`);
  const paymentId = generateSafeId('pay');
  const paymentRef = doc(db, 'payments', paymentId);
  const invoiceNumber = `INV-${params.workspaceId === 'UPSKILLS' ? 'UPS' : 'NGW'}-${new Date().getFullYear()}-${safeKey.slice(-6).toUpperCase()}`;

  try {
    const res = await runTransaction(db, async (tx) => {
      const lockSnap = await tx.get(lockRef);
      if (lockSnap.exists()) {
        return {
          paymentId: (lockSnap.data() as { targetId: string }).targetId,
          invoiceNumber,
          duplicate: true,
        };
      }

      let studentData: {
        paidCents: number;
        partnerId?: string;
        fullName?: string;
      } | null = null;
      let partnerData: { name: string; commissionPercent: number } | null = null;
      let projectData: { paidCents: number; budgetCents: number } | null = null;

      if (params.relatedType === 'COURSE' && params.relatedId) {
        const sSnap = await tx.get(doc(db, 'students', params.relatedId));
        if (sSnap.exists()) {
          studentData = sSnap.data() as { paidCents: number; partnerId?: string; fullName?: string };
          if (studentData.partnerId) {
            const pSnap = await tx.get(doc(db, 'partners', studentData.partnerId));
            if (pSnap.exists()) {
              partnerData = pSnap.data() as { name: string; commissionPercent: number };
            }
          }
        }
      } else if (params.relatedType === 'PROJECT' && params.relatedId) {
        const prSnap = await tx.get(doc(db, 'projects', params.relatedId));
        if (prSnap.exists()) {
          projectData = prSnap.data() as { paidCents: number; budgetCents: number };
        }
      }

      tx.set(lockRef, {
        workspaceId: params.workspaceId,
        scope: 'PAYMENT',
        targetId: paymentId,
        ownerId: params.actor.uid,
        createdAt: serverTimestamp(),
      });

      tx.set(paymentRef, {
        workspaceId: params.workspaceId,
        idempotencyKey: safeKey,
        invoiceNumber,
        customerName: params.customerName,
        ...(params.customerId ? { customerId: params.customerId } : {}),
        ...(params.relatedType ? { relatedType: params.relatedType } : {}),
        ...(params.relatedId ? { relatedId: params.relatedId } : {}),
        ...(params.relatedTitle ? { relatedTitle: params.relatedTitle } : {}),
        entryType: params.entryType,
        amountCents,
        method: params.method,
        status: params.status,
        paymentDate: params.paymentDate,
        ...(params.referenceNumber ? { referenceNumber: params.referenceNumber } : {}),
        ...(params.originalPaymentId ? { originalPaymentId: params.originalPaymentId } : {}),
        ...(params.notes ? { notes: params.notes } : {}),
        recordedByName: params.actor.displayName,
        ownerId: params.actor.uid,
        createdAt: serverTimestamp(),
      });

      const deltaCents =
        params.status === 'Successful'
          ? params.entryType === 'PAYMENT'
            ? amountCents
            : params.entryType === 'REFUND'
              ? -amountCents
              : 0
          : 0;

      if (studentData && params.relatedId && deltaCents !== 0) {
        const nextPaid = Math.max(0, (studentData.paidCents || 0) + deltaCents);
        tx.update(doc(db, 'students', params.relatedId), {
          paidCents: nextPaid,
          updatedAt: serverTimestamp(),
        });

        // Automatically record eligible partner commission exactly once per successful payment
        if (
          params.entryType === 'PAYMENT' &&
          params.status === 'Successful' &&
          studentData.partnerId &&
          partnerData &&
          partnerData.commissionPercent > 0
        ) {
          const commAmount = Math.round((amountCents * partnerData.commissionPercent) / 100);
          if (commAmount > 0) {
            const commId = `com_${paymentId}`;
            tx.set(doc(db, 'commissions', commId), {
              workspaceId: 'UPSKILLS',
              partnerId: studentData.partnerId,
              partnerName: partnerData.name,
              studentId: params.relatedId,
              studentName: studentData.fullName || params.customerName,
              sourcePaymentId: paymentId,
              amountCents: commAmount,
              ratePercent: partnerData.commissionPercent,
              status: 'Payable',
              ownerId: params.actor.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      if (projectData && params.relatedId && deltaCents !== 0) {
        const nextPaid = Math.max(0, (projectData.paidCents || 0) + deltaCents);
        const paymentStatus =
          nextPaid >= projectData.budgetCents && projectData.budgetCents > 0
            ? 'Paid'
            : nextPaid > 0
              ? 'Partial'
              : 'Unpaid';
        tx.update(doc(db, 'projects', params.relatedId), {
          paidCents: nextPaid,
          paymentStatus,
          updatedAt: serverTimestamp(),
        });
      }

      return { paymentId, invoiceNumber, duplicate: false };
    });

    if (!res.duplicate) {
      await logAudit({
        workspaceId: params.workspaceId,
        actorId: params.actor.uid,
        actorName: params.actor.displayName,
        action: `FINANCE_${params.entryType}`,
        entityType: 'Payment',
        entityId: res.paymentId,
        summary: `${params.entryType} (${params.status}) of ${amountCents / 100} for ${params.customerName} [${res.invoiceNumber}]`,
      });
    }

    return res;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `payments/${paymentId}`);
  }
}

export async function ensureDefaultVaultFolders(actor: UserProfile): Promise<void> {
  const defaults: { id: string; workspaceId: WorkspaceId; name: string }[] = [
    { id: 'fld_ups_agreements', workspaceId: 'UPSKILLS', name: 'Agreements' },
    { id: 'fld_ups_students', workspaceId: 'UPSKILLS', name: 'Student Documents' },
    { id: 'fld_ups_certificates', workspaceId: 'UPSKILLS', name: 'Certificates' },
    { id: 'fld_ups_business', workspaceId: 'UPSKILLS', name: 'Business Documents' },
    { id: 'fld_ngw_agreements', workspaceId: 'NEXTGEN', name: 'Client Agreements' },
    { id: 'fld_ngw_invoices', workspaceId: 'NEXTGEN', name: 'Invoices' },
    { id: 'fld_ngw_projects', workspaceId: 'NEXTGEN', name: 'Project Documents' },
    { id: 'fld_ngw_business', workspaceId: 'NEXTGEN', name: 'Business Documents' },
    { id: 'fld_com_important', workspaceId: 'COMMON', name: 'Important Documents' },
    { id: 'fld_com_legal', workspaceId: 'COMMON', name: 'Legal Documents' },
    { id: 'fld_com_other', workspaceId: 'COMMON', name: 'Other Files' },
  ];

  const batch = writeBatch(db);
  let count = 0;
  for (const f of defaults) {
    const canAccess =
      actor.role === 'SUPER_ADMIN' || actor.workspaces.includes(f.workspaceId);
    if (!canAccess) continue;
    const ref = doc(db, 'folders', f.id);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      batch.set(ref, {
        workspaceId: f.workspaceId,
        name: f.name,
        ownerId: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      count++;
    }
  }
  if (count > 0) {
    await batch.commit();
  }
}

export async function archiveLead(lead: LeadRecord, actor: UserProfile): Promise<void> {
  try {
    await updateDoc(doc(db, 'leads', lead.id), {
      archived: true,
      version: lead.version + 1,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'leadActivities', generateSafeId('act')), {
      leadId: lead.id,
      workspaceId: lead.workspaceId,
      type: 'ARCHIVED',
      summary: 'Lead archived',
      ownerId: actor.uid,
      actorName: actor.displayName,
      createdAt: serverTimestamp(),
    });
    await logAudit({
      workspaceId: lead.workspaceId,
      actorId: actor.uid,
      actorName: actor.displayName,
      action: 'LEAD_ARCHIVED',
      entityType: 'Lead',
      entityId: lead.id,
      summary: `Archived lead ${lead.fullName}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `leads/${lead.id}`);
  }
}
