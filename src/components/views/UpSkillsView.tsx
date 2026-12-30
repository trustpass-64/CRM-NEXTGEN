import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Award, CheckCircle2, FileDown, Plus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { logAudit } from '../../lib/crmService';
import { downloadCertificatePdf } from '../../lib/pdf';
import {
  courseInputSchema,
  formatCurrency,
  generateSafeId,
  partnerInputSchema,
  toCents,
} from '../../lib/validation';
import {
  BatchRecord,
  CommissionRecord,
  CourseRecord,
  PartnerRecord,
  StudentRecord,
  UserProfile,
} from '../../types/crm';
import { ConfirmDialog, Modal } from '../ui/Modal';

interface UpSkillsViewProps {
  profile: UserProfile;
  courses: CourseRecord[];
  batches: BatchRecord[];
  students: StudentRecord[];
  partners: PartnerRecord[];
  commissions: CommissionRecord[];
  onRefresh: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function UpSkillsView({
  profile,
  courses,
  batches,
  students,
  partners,
  commissions,
  onRefresh,
  onNotify,
}: UpSkillsViewProps) {
  const [tab, setTab] = useState<'students' | 'courses' | 'batches' | 'partners' | 'commissions'>('students');
  const [courseOpen, setCourseOpen] = useState(false);
  const [batchOpen, setBatchOpen] = useState(false);
  const [studentOpen, setStudentOpen] = useState(false);
  const [partnerOpen, setPartnerOpen] = useState(false);
  const [certConfirm, setCertConfirm] = useState<StudentRecord | null>(null);
  const [payoutTarget, setPayoutTarget] = useState<CommissionRecord | null>(null);
  const [payoutRef, setPayoutRef] = useState('');

  const [courseForm, setCourseForm] = useState({ title: '', description: '', duration: '12 Weeks', fee: '15000' });
  const [batchForm, setBatchForm] = useState({ name: '', courseId: '', instructorName: '', startDate: '', endDate: '', status: 'Upcoming' as 'Upcoming' | 'Ongoing' | 'Completed' });
  const [studentForm, setStudentForm] = useState({ fullName: '', mobile: '', email: '', courseId: '', batchId: '', partnerId: '', admissionDate: new Date().toISOString().slice(0, 10) });
  const [partnerForm, setPartnerForm] = useState({ name: '', contactName: '', mobile: '', email: '', city: '', address: '', referralCode: '', commissionPercent: '10', agreementStatus: 'Active' as 'Pending' | 'Active' | 'Expired', lat: '', lng: '' });

  const saveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = courseInputSchema.safeParse(courseForm);
    if (!parsed.success) {
      onNotify(parsed.error.issues[0]?.message || 'Check course fields.', 'error');
      return;
    }
    try {
      const id = generateSafeId('crs');
      await setDoc(doc(db, 'courses', id), {
        workspaceId: 'UPSKILLS',
        title: parsed.data.title,
        ...(parsed.data.description ? { description: parsed.data.description } : {}),
        duration: parsed.data.duration,
        feeCents: toCents(parsed.data.fee),
        status: 'Active',
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCourseOpen(false);
      setCourseForm({ title: '', description: '', duration: '12 Weeks', fee: '15000' });
      onNotify('Course added.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'courses');
    }
  };

  const saveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const course = courses.find((c) => c.id === batchForm.courseId);
    if (!course) {
      onNotify('Select a course.', 'error');
      return;
    }
    try {
      const id = generateSafeId('bth');
      await setDoc(doc(db, 'batches', id), {
        workspaceId: 'UPSKILLS',
        name: batchForm.name.trim().slice(0, 120),
        courseId: course.id,
        courseTitle: course.title,
        ...(batchForm.instructorName ? { instructorName: batchForm.instructorName.trim().slice(0, 120) } : {}),
        ...(batchForm.startDate ? { startDate: batchForm.startDate } : {}),
        ...(batchForm.endDate ? { endDate: batchForm.endDate } : {}),
        status: batchForm.status,
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setBatchOpen(false);
      onNotify('Batch created.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'batches');
    }
  };

  const saveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const course = courses.find((c) => c.id === studentForm.courseId);
    if (!course) {
      onNotify('Select a course for admission.', 'error');
      return;
    }
    const batch = batches.find((b) => b.id === studentForm.batchId);
    const partner = partners.find((p) => p.id === studentForm.partnerId);
    try {
      const id = generateSafeId('stu');
      await setDoc(doc(db, 'students', id), {
        workspaceId: 'UPSKILLS',
        fullName: studentForm.fullName.trim().slice(0, 120),
        mobile: studentForm.mobile.trim().slice(0, 30),
        ...(studentForm.email.trim() ? { email: studentForm.email.trim().slice(0, 200) } : {}),
        courseId: course.id,
        courseTitle: course.title,
        ...(batch ? { batchId: batch.id, batchName: batch.name, instructorName: batch.instructorName || '' } : {}),
        ...(partner ? { partnerId: partner.id, referralCode: partner.referralCode } : {}),
        admissionDate: studentForm.admissionDate,
        admissionStatus: 'Enrolled',
        feeCents: course.feeCents,
        paidCents: 0,
        certificateStatus: 'Pending',
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        workspaceId: 'UPSKILLS',
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'STUDENT_ADMITTED',
        entityType: 'Student',
        entityId: id,
        summary: `Admitted ${studentForm.fullName} to ${course.title}`,
      });
      setStudentOpen(false);
      onNotify('Student admitted.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'students');
    }
  };

  const savePartner = async (e: React.FormEvent) => {
    e.preventDefault();
    const latNum = partnerForm.lat.trim() ? Number(partnerForm.lat) : undefined;
    const lngNum = partnerForm.lng.trim() ? Number(partnerForm.lng) : undefined;
    const parsed = partnerInputSchema.safeParse({
      ...partnerForm,
      lat: Number.isFinite(latNum) ? latNum : undefined,
      lng: Number.isFinite(lngNum) ? lngNum : undefined,
    });
    if (!parsed.success) {
      onNotify(parsed.error.issues[0]?.message || 'Check partner fields.', 'error');
      return;
    }
    try {
      const id = generateSafeId('prt');
      await setDoc(doc(db, 'partners', id), {
        workspaceId: 'UPSKILLS',
        name: parsed.data.name,
        ...(parsed.data.contactName ? { contactName: parsed.data.contactName } : {}),
        ...(parsed.data.mobile ? { mobile: parsed.data.mobile } : {}),
        ...(parsed.data.email ? { email: parsed.data.email } : {}),
        ...(parsed.data.city ? { city: parsed.data.city } : {}),
        ...(parsed.data.address ? { address: parsed.data.address } : {}),
        referralCode: parsed.data.referralCode.toUpperCase(),
        commissionPercent: parsed.data.commissionPercent,
        agreementStatus: parsed.data.agreementStatus,
        ...(typeof parsed.data.lat === 'number' ? { lat: parsed.data.lat } : {}),
        ...(typeof parsed.data.lng === 'number' ? { lng: parsed.data.lng } : {}),
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setPartnerOpen(false);
      onNotify('Partner institute added.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'partners');
    }
  };

  const issueCertificate = async (st: StudentRecord) => {
    const certRef = `UPS-CERT-${new Date().getFullYear()}-${st.id.slice(-6).toUpperCase()}`;
    const issuedAt = new Date().toISOString().slice(0, 10);
    try {
      await updateDoc(doc(db, 'students', st.id), {
        certificateStatus: 'Issued',
        certificateRef: certRef,
        certificateIssuedAt: issuedAt,
        admissionStatus: 'Completed',
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        workspaceId: 'UPSKILLS',
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'CERTIFICATE_ISSUED',
        entityType: 'Student',
        entityId: st.id,
        summary: `Issued certificate ${certRef} to ${st.fullName}`,
      });
      onNotify(`Certificate ${certRef} issued.`, 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${st.id}`);
    } finally {
      setCertConfirm(null);
    }
  };

  const markCommissionPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payoutTarget || payoutTarget.status === 'Paid') return;
    try {
      await updateDoc(doc(db, 'commissions', payoutTarget.id), {
        status: 'Paid',
        payoutRef: payoutRef.trim().slice(0, 120),
        paidAt: new Date().toISOString().slice(0, 10),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        workspaceId: 'UPSKILLS',
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'COMMISSION_PAID',
        entityType: 'Commission',
        entityId: payoutTarget.id,
        summary: `Marked payout ${payoutRef} paid to ${payoutTarget.partnerName || payoutTarget.partnerId}`,
      });
      setPayoutTarget(null);
      setPayoutRef('');
      onNotify('Commission marked paid.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `commissions/${payoutTarget.id}`);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            UpSkills by NextGen
          </h1>
          <p className="text-xs text-slate-500">
            Courses, batches, student admissions, partner referrals, commissions, and certificates
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setCourseOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Course</button>
          <button type="button" onClick={() => setBatchOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Batch</button>
          <button type="button" onClick={() => setPartnerOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Partner</button>
          <button type="button" onClick={() => setStudentOpen(true)} className="rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Admit student</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        {([
          ['students', `Students (${students.length})`],
          ['courses', `Courses (${courses.length})`],
          ['batches', `Batches (${batches.length})`],
          ['partners', `Partners (${partners.length})`],
          ['commissions', `Commissions (${commissions.length})`],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap ${
              tab === key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        {tab === 'students' && (
          students.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No student admissions yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Student</th>
                  <th className="px-3 py-2.5 font-medium">Course & Batch</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Fee / Paid</th>
                  <th className="px-3 py-2.5 font-medium">Certificate</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {students.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{s.fullName}</p>
                      <p className="font-mono text-slate-500">{s.mobile}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="text-slate-900">{s.courseTitle}</p>
                      <p className="text-slate-500">{s.batchName || 'No batch'}{s.referralCode ? ` · Ref: ${s.referralCode}` : ''}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{s.admissionStatus}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      <span className="text-slate-900">{formatCurrency(s.paidCents)}</span>
                      <span className="text-slate-400"> / {formatCurrency(s.feeCents)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {s.certificateStatus}
                      {s.certificateRef ? ` · ${s.certificateRef}` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1">
                      {s.certificateStatus !== 'Issued' ? (
                        <button
                          type="button"
                          onClick={() => setCertConfirm(s)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <Award className="h-3 w-3" /> Issue cert
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => downloadCertificatePdf(s)}
                          className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                        >
                          <FileDown className="h-3 w-3" /> PDF
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'courses' && (
          courses.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No courses created yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Course title</th>
                  <th className="px-3 py-2.5 font-medium">Duration</th>
                  <th className="px-3 py-2.5 font-medium text-right">Fee</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {courses.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{c.title}</p>
                      <p className="text-slate-500">{c.description || '—'}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">{c.duration}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">{formatCurrency(c.feeCents)}</td>
                    <td className="px-4 py-2.5 text-slate-600">{c.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'batches' && (
          batches.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No batches created yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Batch</th>
                  <th className="px-3 py-2.5 font-medium">Course</th>
                  <th className="px-3 py-2.5 font-medium">Instructor</th>
                  <th className="px-3 py-2.5 font-medium">Dates</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{b.name}</td>
                    <td className="px-3 py-2.5 text-slate-700">{b.courseTitle}</td>
                    <td className="px-3 py-2.5 text-slate-700">{b.instructorName || '—'}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">{b.startDate || '—'} → {b.endDate || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-600">{b.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'partners' && (
          partners.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No institutional partners added yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Partner institute</th>
                  <th className="px-3 py-2.5 font-medium">Referral code</th>
                  <th className="px-3 py-2.5 font-medium text-right">Commission</th>
                  <th className="px-3 py-2.5 font-medium">City</th>
                  <th className="px-4 py-2.5 font-medium">Agreement</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {partners.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-2.5">
                      <p className="font-medium text-slate-900">{p.name}</p>
                      <p className="text-slate-500">{p.contactName || p.email || '—'}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-900">{p.referralCode}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{p.commissionPercent}%</td>
                    <td className="px-3 py-2.5 text-slate-600">{p.city || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-600">{p.agreementStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'commissions' && (
          commissions.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">Commissions appear automatically when a referred student payment succeeds.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Partner</th>
                  <th className="px-3 py-2.5 font-medium">Student</th>
                  <th className="px-3 py-2.5 font-medium text-right">Amount</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {commissions.map((cm) => (
                  <tr key={cm.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{cm.partnerName || cm.partnerId}</td>
                    <td className="px-3 py-2.5 text-slate-700">{cm.studentName || cm.studentId}</td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">{formatCurrency(cm.amountCents)}</td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {cm.status}{cm.payoutRef ? ` · ${cm.payoutRef}` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {cm.status === 'Payable' && (profile.role === 'SUPER_ADMIN' || profile.role === 'BRAND_ADMIN') ? (
                        <button
                          type="button"
                          onClick={() => setPayoutTarget(cm)}
                          className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-emerald-800"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Mark paid
                        </button>
                      ) : (
                        <span className="text-slate-400">{cm.paidAt || '—'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>

      {/* Modals */}
      <Modal open={courseOpen} onClose={() => setCourseOpen(false)} title="Add UpSkills course">
        <form onSubmit={saveCourse} className="space-y-3">
          <label className="block text-xs"><span className="font-medium text-slate-700">Title *</span><input required value={courseForm.title} onChange={(e) => setCourseForm({ ...courseForm, title: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Duration *</span><input required value={courseForm.duration} onChange={(e) => setCourseForm({ ...courseForm, duration: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Fee (INR) *</span><input required type="number" min="0" value={courseForm.fee} onChange={(e) => setCourseForm({ ...courseForm, fee: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
          </div>
          <label className="block text-xs"><span className="font-medium text-slate-700">Description</span><textarea rows={3} value={courseForm.description} onChange={(e) => setCourseForm({ ...courseForm, description: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setCourseOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Save course</button></div>
        </form>
      </Modal>

      <Modal open={batchOpen} onClose={() => setBatchOpen(false)} title="Create training batch">
        <form onSubmit={saveBatch} className="space-y-3">
          <label className="block text-xs"><span className="font-medium text-slate-700">Batch name *</span><input required value={batchForm.name} onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          <label className="block text-xs"><span className="font-medium text-slate-700">Course *</span><select required value={batchForm.courseId} onChange={(e) => setBatchForm({ ...batchForm, courseId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option value="">Select course...</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Instructor</span><input value={batchForm.instructorName} onChange={(e) => setBatchForm({ ...batchForm, instructorName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Status</span><select value={batchForm.status} onChange={(e) => setBatchForm({ ...batchForm, status: e.target.value as 'Upcoming' | 'Ongoing' | 'Completed' })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option value="Upcoming">Upcoming</option><option value="Ongoing">Ongoing</option><option value="Completed">Completed</option></select></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Start date</span><input type="date" value={batchForm.startDate} onChange={(e) => setBatchForm({ ...batchForm, startDate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">End date</span><input type="date" value={batchForm.endDate} onChange={(e) => setBatchForm({ ...batchForm, endDate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setBatchOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Create batch</button></div>
        </form>
      </Modal>

      <Modal open={studentOpen} onClose={() => setStudentOpen(false)} title="Admit new student">
        <form onSubmit={saveStudent} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Full name *</span><input required value={studentForm.fullName} onChange={(e) => setStudentForm({ ...studentForm, fullName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Mobile *</span><input required value={studentForm.mobile} onChange={(e) => setStudentForm({ ...studentForm, mobile: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Email</span><input type="email" value={studentForm.email} onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Admission date</span><input type="date" value={studentForm.admissionDate} onChange={(e) => setStudentForm({ ...studentForm, admissionDate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Course *</span><select required value={studentForm.courseId} onChange={(e) => setStudentForm({ ...studentForm, courseId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option value="">Select course...</option>{courses.map((c) => <option key={c.id} value={c.id}>{c.title} ({formatCurrency(c.feeCents)})</option>)}</select></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Batch</span><select value={studentForm.batchId} onChange={(e) => setStudentForm({ ...studentForm, batchId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option value="">Unassigned</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          </div>
          <label className="block text-xs"><span className="font-medium text-slate-700">Referred by partner institute</span><select value={studentForm.partnerId} onChange={(e) => setStudentForm({ ...studentForm, partnerId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option value="">Direct admission</option>{partners.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.referralCode} · {p.commissionPercent}%)</option>)}</select></label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setStudentOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Confirm admission</button></div>
        </form>
      </Modal>

      <Modal open={partnerOpen} onClose={() => setPartnerOpen(false)} title="Add institutional partner">
        <form onSubmit={savePartner} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Institute name *</span><input required value={partnerForm.name} onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Referral code *</span><input required value={partnerForm.referralCode} onChange={(e) => setPartnerForm({ ...partnerForm, referralCode: e.target.value })} placeholder="e.g. INST-BLR01" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Contact person</span><input value={partnerForm.contactName} onChange={(e) => setPartnerForm({ ...partnerForm, contactName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Commission (%)</span><input type="number" min="0" max="100" step="0.5" value={partnerForm.commissionPercent} onChange={(e) => setPartnerForm({ ...partnerForm, commissionPercent: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Mobile</span><input value={partnerForm.mobile} onChange={(e) => setPartnerForm({ ...partnerForm, mobile: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">City</span><input value={partnerForm.city} onChange={(e) => setPartnerForm({ ...partnerForm, city: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Latitude (optional map pin)</span><input type="number" step="any" value={partnerForm.lat} onChange={(e) => setPartnerForm({ ...partnerForm, lat: e.target.value })} placeholder="12.9716" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Longitude (optional map pin)</span><input type="number" step="any" value={partnerForm.lng} onChange={(e) => setPartnerForm({ ...partnerForm, lng: e.target.value })} placeholder="77.5946" className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
          </div>
          <label className="block text-xs"><span className="font-medium text-slate-700">Agreement status</span><select value={partnerForm.agreementStatus} onChange={(e) => setPartnerForm({ ...partnerForm, agreementStatus: e.target.value as 'Pending' | 'Active' | 'Expired' })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option value="Active">Active</option><option value="Pending">Pending</option><option value="Expired">Expired</option></select></label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setPartnerOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Save partner</button></div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(certConfirm)}
        onCancel={() => setCertConfirm(null)}
        title="Confirm certificate issuance"
        description={
          certConfirm
            ? `Issue an official UpSkills certificate to ${certConfirm.fullName} for ${certConfirm.courseTitle}? Certificates are only marked Issued after explicit confirmation.`
            : ''
        }
        confirmLabel="Issue certificate"
        onConfirm={() => {
          if (certConfirm) void issueCertificate(certConfirm);
        }}
      />

      <Modal open={Boolean(payoutTarget)} onClose={() => setPayoutTarget(null)} title="Record commission payout" maxWidth="max-w-md">
        <form onSubmit={markCommissionPaid} className="space-y-3">
          <p className="text-xs text-slate-600">
            Mark {payoutTarget ? formatCurrency(payoutTarget.amountCents) : ''} payable to{' '}
            <strong>{payoutTarget?.partnerName}</strong> as paid. Once paid, duplicate payout is locked.
          </p>
          <label className="block text-xs">
            <span className="font-medium text-slate-700">Payment reference / UTR *</span>
            <input required value={payoutRef} onChange={(e) => setPayoutRef(e.target.value)} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" />
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setPayoutTarget(null)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button>
            <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-xs font-medium text-white">Mark paid</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
