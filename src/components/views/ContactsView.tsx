import React, { useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Plus, Search } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { formatCurrency, generateSafeId } from '../../lib/validation';
import {
  BrandFilter,
  BusinessWorkspaceId,
  ContactRecord,
  PaymentRecord,
  ProjectRecord,
  UserProfile,
} from '../../types/crm';
import { Modal } from '../ui/Modal';

interface ContactsViewProps {
  profile: UserProfile;
  brandFilter: BrandFilter;
  contacts: ContactRecord[];
  payments: PaymentRecord[];
  projects: ProjectRecord[];
  onRefresh: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function ContactsView({
  profile,
  brandFilter,
  contacts,
  payments,
  projects,
  onRefresh,
  onNotify,
}: ContactsViewProps) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<ContactRecord | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const allowedWs: BusinessWorkspaceId[] =
    profile.role === 'SUPER_ADMIN'
      ? ['UPSKILLS', 'NEXTGEN']
      : profile.workspaces.filter((w): w is BusinessWorkspaceId => w === 'UPSKILLS' || w === 'NEXTGEN');

  const [form, setForm] = useState({
    workspaceId: (brandFilter === 'ALL' ? allowedWs[0] || 'UPSKILLS' : brandFilter) as BusinessWorkspaceId,
    fullName: '',
    mobile: '',
    email: '',
    organization: '',
    city: '',
    type: 'Client' as 'Customer' | 'Client' | 'Student',
    notes: '',
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts.filter((c) => {
      if (c.archived) return false;
      if (brandFilter !== 'ALL' && c.workspaceId !== brandFilter) return false;
      if (q) {
        return `${c.fullName} ${c.mobile} ${c.email || ''} ${c.organization || ''} ${c.city || ''}`
          .toLowerCase()
          .includes(q);
      }
      return true;
    });
  }, [contacts, brandFilter, search]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const id = generateSafeId('cnt');
      await setDoc(doc(db, 'contacts', id), {
        workspaceId: form.workspaceId,
        fullName: form.fullName.trim().slice(0, 120),
        mobile: form.mobile.trim().slice(0, 30),
        ...(form.email.trim() ? { email: form.email.trim().slice(0, 200) } : {}),
        ...(form.organization.trim() ? { organization: form.organization.trim().slice(0, 160) } : {}),
        ...(form.city.trim() ? { city: form.city.trim().slice(0, 80) } : {}),
        type: form.type,
        ...(form.notes.trim() ? { notes: form.notes.trim().slice(0, 2000) } : {}),
        archived: false,
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCreateOpen(false);
      onNotify('Contact saved.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'contacts');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Contacts & Clients</h1>
          <p className="text-xs text-slate-500">
            Unified profiles created directly or via safe lead conversion
          </p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
        >
          <Plus className="h-3.5 w-3.5" /> Add contact
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search contacts..."
          className="w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 py-2 text-xs"
        />
      </div>

      <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
        {filtered.length === 0 ? (
          <p className="p-8 text-center text-xs text-slate-500">
            No contacts yet. Convert a lead or add a customer/client directly.
          </p>
        ) : (
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-3 py-2.5 font-medium">Brand</th>
                <th className="px-3 py-2.5 font-medium">Type</th>
                <th className="px-3 py-2.5 font-medium">Mobile</th>
                <th className="px-3 py-2.5 font-medium">Email</th>
                <th className="px-4 py-2.5 font-medium">City</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => setSelected(c)}
                  className="hover:bg-slate-50 cursor-pointer"
                >
                  <td className="px-4 py-2.5 font-medium text-slate-900">
                    {c.fullName}
                    {c.organization && <p className="text-slate-500 font-normal">{c.organization}</p>}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600">{c.workspaceId}</td>
                  <td className="px-3 py-2.5 text-slate-600">{c.type}</td>
                  <td className="px-3 py-2.5 font-mono tabular-nums text-slate-800">{c.mobile}</td>
                  <td className="px-3 py-2.5 text-slate-600">{c.email || '—'}</td>
                  <td className="px-4 py-2.5 text-slate-600">{c.city || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected?.fullName || 'Contact details'}
        subtitle={selected ? `${selected.workspaceId} · ${selected.type}` : ''}
      >
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 border-b border-slate-200 pb-3">
              <div><span className="text-slate-500">Mobile:</span> <span className="font-mono">{selected.mobile}</span></div>
              <div><span className="text-slate-500">Email:</span> {selected.email || '—'}</div>
              <div><span className="text-slate-500">Organization:</span> {selected.organization || '—'}</div>
              <div><span className="text-slate-500">Source Lead:</span> {selected.sourceLeadId || 'Direct'}</div>
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 mb-1.5">Related payments</h3>
              {payments.filter((p) => p.customerName === selected.fullName || p.customerId === selected.id).length === 0 ? (
                <p className="text-slate-500">No payments linked yet.</p>
              ) : (
                <ul className="space-y-1">
                  {payments
                    .filter((p) => p.customerName === selected.fullName || p.customerId === selected.id)
                    .map((p) => (
                      <li key={p.id} className="flex justify-between font-mono tabular-nums">
                        <span>{p.invoiceNumber} · {p.status}</span>
                        <span>{formatCurrency(p.amountCents)}</span>
                      </li>
                    ))}
                </ul>
              )}
            </div>
            <div>
              <h3 className="font-semibold text-slate-900 mb-1.5">Related projects</h3>
              {projects.filter((pr) => pr.clientName === selected.fullName || pr.clientId === selected.id).length === 0 ? (
                <p className="text-slate-500">No projects linked yet.</p>
              ) : (
                <ul className="space-y-1">
                  {projects
                    .filter((pr) => pr.clientName === selected.fullName || pr.clientId === selected.id)
                    .map((pr) => (
                      <li key={pr.id}>{pr.name} · {pr.status}</li>
                    ))}
                </ul>
              )}
            </div>
            {selected.notes && (
              <div>
                <h3 className="font-semibold text-slate-900 mb-1">Notes</h3>
                <p className="text-slate-600 whitespace-pre-wrap">{selected.notes}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add contact / client">
        <form onSubmit={handleCreate} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Workspace</span>
              <select
                value={form.workspaceId}
                onChange={(e) => setForm({ ...form, workspaceId: e.target.value as BusinessWorkspaceId })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                {allowedWs.map((ws) => <option key={ws} value={ws}>{ws}</option>)}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Type</span>
              <select
                value={form.type}
                onChange={(e) => setForm({ ...form, type: e.target.value as 'Customer' | 'Client' | 'Student' })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="Client">Client</option>
                <option value="Student">Student</option>
                <option value="Customer">Customer</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Full name *</span>
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Mobile *</span>
              <input required value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Email</span>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Organization</span>
              <input value={form.organization} onChange={(e) => setForm({ ...form, organization: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
            </label>
          </div>
          <label className="block text-xs">
            <span className="font-medium text-slate-700">City</span>
            <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
          </label>
          <label className="block text-xs">
            <span className="font-medium text-slate-700">Notes</span>
            <textarea rows={3} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" />
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button type="button" onClick={() => setCreateOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button>
            <button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Save contact</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
