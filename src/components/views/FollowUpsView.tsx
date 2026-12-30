import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { CalendarPlus, CheckCircle2, Plus, Video } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { createCalendarEvent, createGoogleMeetSpace } from '../../lib/workspaceApi';
import {
  followUpInputSchema,
  formatDateTime,
  generateSafeId,
  isSafeHttpUrl,
} from '../../lib/validation';
import {
  BrandFilter,
  BusinessWorkspaceId,
  ContactRecord,
  FOLLOW_UP_TYPES,
  FollowUpRecord,
  FollowUpType,
  LeadRecord,
  UserProfile,
} from '../../types/crm';
import { ConfirmDialog, Modal } from '../ui/Modal';

interface FollowUpsViewProps {
  profile: UserProfile;
  brandFilter: BrandFilter;
  followUps: FollowUpRecord[];
  leads: LeadRecord[];
  contacts: ContactRecord[];
  onRefresh: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function FollowUpsView({
  profile,
  brandFilter,
  followUps,
  leads,
  contacts,
  onRefresh,
  onNotify,
}: FollowUpsViewProps) {
  const [tab, setTab] = useState<'today' | 'overdue' | 'upcoming' | 'completed'>('today');
  const [modalOpen, setModalOpen] = useState(false);
  const [calendarConfirm, setCalendarConfirm] = useState<FollowUpRecord | null>(null);
  const [meetBusyId, setMeetBusyId] = useState<string | null>(null);

  const allowedWs: BusinessWorkspaceId[] =
    profile.role === 'SUPER_ADMIN'
      ? ['UPSKILLS', 'NEXTGEN']
      : profile.workspaces.filter((w): w is BusinessWorkspaceId => w === 'UPSKILLS' || w === 'NEXTGEN');

  const [form, setForm] = useState({
    workspaceId: (brandFilter === 'ALL' ? allowedWs[0] || 'UPSKILLS' : brandFilter) as BusinessWorkspaceId,
    entityType: 'LEAD' as 'LEAD' | 'CONTACT',
    entityId: '',
    type: 'Call' as FollowUpType,
    dueAt: new Date(Date.now() + 3600000).toISOString().slice(0, 16),
    notes: '',
  });

  const categorized = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);

    const list = followUps.filter((f) => brandFilter === 'ALL' || f.workspaceId === brandFilter);
    return {
      today: list.filter((f) => {
        const t = new Date(f.dueAt).getTime();
        return f.status !== 'Completed' && t >= startOfToday.getTime() && t <= endOfToday.getTime();
      }),
      overdue: list.filter(
        (f) => f.status !== 'Completed' && new Date(f.dueAt).getTime() < startOfToday.getTime(),
      ),
      upcoming: list.filter(
        (f) => f.status !== 'Completed' && new Date(f.dueAt).getTime() > endOfToday.getTime(),
      ),
      completed: list.filter((f) => f.status === 'Completed'),
    };
  }, [followUps, brandFilter]);

  const activeItems = categorized[tab];

  const selectableEntities = useMemo(() => {
    return form.entityType === 'LEAD'
      ? leads
          .filter((l) => !l.archived && l.workspaceId === form.workspaceId)
          .map((l) => ({ id: l.id, label: `${l.fullName} (${l.mobile})` }))
      : contacts
          .filter((c) => !c.archived && c.workspaceId === form.workspaceId)
          .map((c) => ({ id: c.id, label: `${c.fullName} (${c.mobile})` }));
  }, [form.entityType, form.workspaceId, leads, contacts]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = selectableEntities.find((x) => x.id === form.entityId);
    const dueIso = new Date(form.dueAt).toISOString();
    const parsed = followUpInputSchema.safeParse({
      workspaceId: form.workspaceId,
      entityType: form.entityType,
      entityId: form.entityId,
      entityName: target?.label.split(' (')[0] || '',
      type: form.type,
      dueAt: dueIso,
      notes: form.notes,
      assignedTo: profile.uid,
      assignedName: profile.displayName,
    });
    if (!parsed.success) {
      onNotify('Select a valid lead or contact and due date.', 'error');
      return;
    }
    try {
      const id = generateSafeId('fu');
      await setDoc(doc(db, 'followUps', id), {
        ...parsed.data,
        status: 'Pending',
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setModalOpen(false);
      onNotify('Follow-up scheduled.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'followUps');
    }
  };

  const markComplete = async (fu: FollowUpRecord) => {
    try {
      await updateDoc(doc(db, 'followUps', fu.id), {
        status: 'Completed',
        updatedAt: serverTimestamp(),
      });
      onNotify('Follow-up marked completed.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `followUps/${fu.id}`);
    }
  };

  const attachMeetLink = async (fu: FollowUpRecord) => {
    setMeetBusyId(fu.id);
    try {
      const space = await createGoogleMeetSpace();
      await updateDoc(doc(db, 'followUps', fu.id), {
        meetLink: space.meetingUri,
        updatedAt: serverTimestamp(),
      });
      onNotify('Google Meet link created and attached.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Unable to create Google Meet link.',
        'error',
      );
    } finally {
      setMeetBusyId(null);
    }
  };

  const syncToCalendar = async (fu: FollowUpRecord) => {
    try {
      const start = new Date(fu.dueAt);
      const end = new Date(start.getTime() + 30 * 60 * 1000);
      const created = await createCalendarEvent({
        summary: `${fu.type}: ${fu.entityName} (${fu.workspaceId})`,
        description: fu.notes || 'NextGen CRM scheduled follow-up',
        startIso: start.toISOString(),
        endIso: end.toISOString(),
        meetLink: fu.meetLink,
      });
      await updateDoc(doc(db, 'followUps', fu.id), {
        calendarEventId: created.id,
        updatedAt: serverTimestamp(),
      });
      onNotify('Added to Google Calendar.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Calendar sync failed.', 'error');
    } finally {
      setCalendarConfirm(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Follow-ups</h1>
          <p className="text-xs text-slate-500">
            Stored in UTC and rendered in your local timezone ({profile.timezone || 'local'})
          </p>
        </div>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
        >
          <Plus className="h-3.5 w-3.5" /> Schedule follow-up
        </button>
      </div>

      <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        {(['today', 'overdue', 'upcoming', 'completed'] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize ${
              tab === k ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {k} ({categorized[k].length})
          </button>
        ))}
      </div>

      <div className="rounded-lg border border-slate-200 bg-white divide-y divide-slate-100">
        {activeItems.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            No {tab} follow-ups in this workspace.
          </p>
        ) : (
          activeItems.map((fu) => (
            <div key={fu.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">{fu.entityName}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {fu.type} · {fu.workspaceId} · {formatDateTime(fu.dueAt, profile.timezone)} ·{' '}
                  {fu.assignedName || 'Unassigned'}
                </p>
                {fu.notes && <p className="text-xs text-slate-600 mt-1">{fu.notes}</p>}
                {fu.meetLink && isSafeHttpUrl(fu.meetLink) && (
                  <a
                    href={fu.meetLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 mt-1.5 text-xs font-medium text-blue-700 hover:underline"
                  >
                    <Video className="h-3.5 w-3.5" /> Join Google Meet
                  </a>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {fu.status !== 'Completed' && (
                  <>
                    <button
                      type="button"
                      onClick={() => attachMeetLink(fu)}
                      disabled={meetBusyId === fu.id}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                    >
                      <Video className="h-3.5 w-3.5" />
                      {meetBusyId === fu.id ? 'Creating...' : 'Meet'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setCalendarConfirm(fu)}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <CalendarPlus className="h-3.5 w-3.5" />
                      {fu.calendarEventId ? 'Synced' : 'Calendar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => markComplete(fu)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Schedule follow-up">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Workspace</span>
              <select
                value={form.workspaceId}
                onChange={(e) =>
                  setForm({ ...form, workspaceId: e.target.value as BusinessWorkspaceId, entityId: '' })
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                {allowedWs.map((ws) => (
                  <option key={ws} value={ws}>{ws}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Entity type</span>
              <select
                value={form.entityType}
                onChange={(e) =>
                  setForm({ ...form, entityType: e.target.value as 'LEAD' | 'CONTACT', entityId: '' })
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="LEAD">Lead</option>
                <option value="CONTACT">Contact / Client</option>
              </select>
            </label>
          </div>
          <label className="block text-xs">
            <span className="font-medium text-slate-700">Select {form.entityType.toLowerCase()} *</span>
            <select
              required
              value={form.entityId}
              onChange={(e) => setForm({ ...form, entityId: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Choose record...</option>
              {selectableEntities.map((ent) => (
                <option key={ent.id} value={ent.id}>{ent.label}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Type</span>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as FollowUpType })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                {FOLLOW_UP_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Date & time *</span>
              <input
                required
                type="datetime-local"
                value={form.dueAt}
                onChange={(e) => setForm({ ...form, dueAt: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </label>
          </div>
          <label className="block text-xs">
            <span className="font-medium text-slate-700">Discussion notes</span>
            <textarea
              rows={3}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              Schedule
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(calendarConfirm)}
        onCancel={() => setCalendarConfirm(null)}
        title="Add event to Google Calendar?"
        description={
          calendarConfirm
            ? `Create a 30-minute Google Calendar event for "${calendarConfirm.type}: ${calendarConfirm.entityName}"?`
            : ''
        }
        confirmLabel="Create calendar event"
        onConfirm={() => {
          if (calendarConfirm) void syncToCalendar(calendarConfirm);
        }}
      />
    </div>
  );
}
