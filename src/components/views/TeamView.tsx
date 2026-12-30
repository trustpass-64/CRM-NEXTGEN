import React, { useMemo, useState } from 'react';
import { Shield, UserCog } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../../lib/firebase';
import {
  FollowUpRecord,
  LeadRecord,
  TaskRecord,
  UserProfile,
  UserRole,
  UserStatus,
  WorkspaceId,
} from '../../types/crm';
import { logAudit } from '../../lib/crmService';
import { Modal } from '../ui/Modal';

interface TeamViewProps {
  profile: UserProfile;
  users: UserProfile[];
  leads: LeadRecord[];
  followUps: FollowUpRecord[];
  tasks: TaskRecord[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

const ALL_ROLES: UserRole[] = [
  'SUPER_ADMIN',
  'BRAND_ADMIN',
  'SALES_EXECUTIVE',
  'PROJECT_MANAGER',
  'EMPLOYEE',
];

const ALL_WORKSPACES: WorkspaceId[] = ['UPSKILLS', 'NEXTGEN', 'COMMON'];

export function TeamView({
  profile,
  users,
  leads,
  followUps,
  tasks,
  onRefresh,
  onToast,
}: TeamViewProps) {
  const [editing, setEditing] = useState<UserProfile | null>(null);
  const [role, setRole] = useState<UserRole>('EMPLOYEE');
  const [status, setStatus] = useState<UserStatus>('ACTIVE');
  const [workspaces, setWorkspaces] = useState<WorkspaceId[]>(['COMMON']);
  const [designation, setDesignation] = useState('');
  const [department, setDepartment] = useState('');
  const [saving, setSaving] = useState(false);

  const isSuperAdmin = profile.role === 'SUPER_ADMIN';

  const statsByUser = useMemo(() => {
    const map: Record<
      string,
      { leads: number; converted: number; followUpsDone: number; tasksDone: number }
    > = {};
    for (const u of users) {
      map[u.uid] = { leads: 0, converted: 0, followUpsDone: 0, tasksDone: 0 };
    }
    for (const l of leads) {
      const id = l.assignedTo || l.ownerId;
      if (map[id]) {
        map[id].leads += 1;
        if (l.status === 'Converted') map[id].converted += 1;
      }
    }
    for (const f of followUps) {
      const id = f.assignedTo || f.ownerId;
      if (map[id] && f.status === 'Completed') {
        map[id].followUpsDone += 1;
      }
    }
    for (const t of tasks) {
      const id = t.assigneeId || t.ownerId;
      if (map[id] && t.status === 'Done') {
        map[id].tasksDone += 1;
      }
    }
    return map;
  }, [users, leads, followUps, tasks]);

  function openEdit(u: UserProfile) {
    setEditing(u);
    setRole(u.role);
    setStatus(u.status);
    setWorkspaces([...u.workspaces]);
    setDesignation(u.designation || '');
    setDepartment(u.department || '');
  }

  function toggleWorkspace(ws: WorkspaceId) {
    setWorkspaces((prev) =>
      prev.includes(ws) ? prev.filter((item) => item !== ws) : [...prev, ws],
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editing || !isSuperAdmin) return;
    if (workspaces.length === 0) {
      onToast('Assign at least one workspace.', 'error');
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', editing.uid), {
        role,
        status,
        workspaces,
        designation: designation.trim().slice(0, 100),
        department: department.trim().slice(0, 100),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        workspaceId: 'COMMON',
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'USER_PERMISSIONS_UPDATED',
        entityType: 'User',
        entityId: editing.uid,
        summary: `Updated ${editing.email}: role=${role}, status=${status}, workspaces=${workspaces.join(',')}`,
      });
      await onRefresh();
      setEditing(null);
      onToast('Employee permissions updated.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to update employee.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Team & Permissions</h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Role-based access control and workspace isolation enforced in Firestore rules.
        </p>
      </div>

      {!isSuperAdmin && (
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
          <Shield className="h-4 w-4 text-slate-500" />
          Only Super Admins can modify roles, workspaces, or account activation status.
        </div>
      )}

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Workspaces</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Leads</th>
                <th className="px-4 py-3 text-right">Converted</th>
                <th className="px-4 py-3 text-right">Follow-ups</th>
                <th className="px-4 py-3 text-right">Tasks Done</th>
                {isSuperAdmin && <th className="px-4 py-3 text-right">Manage</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.length === 0 ? (
                <tr>
                  <td colSpan={isSuperAdmin ? 9 : 8} className="px-4 py-10 text-center text-sm text-slate-500">
                    No team members visible for your role.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const st = statsByUser[u.uid] || {
                    leads: 0,
                    converted: 0,
                    followUpsDone: 0,
                    tasksDone: 0,
                  };
                  return (
                    <tr key={u.uid} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{u.displayName}</div>
                        <div className="text-xs text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-slate-800">
                        {u.role.replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        {u.workspaces.join(', ')}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`text-xs font-semibold ${
                            u.status === 'ACTIVE'
                              ? 'text-emerald-700'
                              : u.status === 'PENDING'
                                ? 'text-amber-700'
                                : 'text-rose-700'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {st.leads}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-emerald-700">
                        {st.converted}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {st.followUpsDone}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {st.tasksDone}
                      </td>
                      {isSuperAdmin && (
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => openEdit(u)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <UserCog className="h-3.5 w-3.5" />
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Manage Access — ${editing?.displayName ?? ''}`}
        subtitle={editing?.email}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Role</label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {ALL_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r.replace(/_/g, ' ')}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as UserStatus)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="PENDING">PENDING</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Assigned Workspaces</label>
            <div className="mt-2 flex flex-wrap gap-3">
              {ALL_WORKSPACES.map((ws) => (
                <label key={ws} className="inline-flex items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={workspaces.includes(ws)}
                    onChange={() => toggleWorkspace(ws)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-700"
                  />
                  {ws}
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Designation</label>
              <input
                type="text"
                value={designation}
                onChange={(e) => setDesignation(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-md border border-slate-300 px-4 py-2 text-xs font-medium text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Permissions'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
