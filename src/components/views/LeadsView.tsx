import React, { useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Archive,
  ArrowRightCircle,
  Download,
  History,
  Kanban,
  List,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  archiveLead,
  convertLeadTransaction,
  logAudit,
  updateLeadStatusWithConcurrency,
} from '../../lib/crmService';
import {
  buildLeadDedupeKey,
  downloadCsv,
  formatCurrency,
  formatDateTime,
  generateSafeId,
  leadInputSchema,
  normalizePhone,
  toCents,
} from '../../lib/validation';
import {
  BrandFilter,
  BusinessWorkspaceId,
  LEAD_SOURCES,
  LEAD_STATUSES,
  LeadActivityRecord,
  LeadRecord,
  LeadSource,
  LeadStatus,
  UserProfile,
} from '../../types/crm';
import { ConfirmDialog, Modal } from '../ui/Modal';

interface LeadsViewProps {
  profile: UserProfile;
  brandFilter: BrandFilter;
  leads: LeadRecord[];
  onRefresh: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

const PIPELINE_COLS: LeadStatus[] = [
  'New',
  'Contacted',
  'Interested',
  'Meeting Scheduled',
  'Proposal Sent',
  'Negotiation',
  'Converted',
];

export function LeadsView({ profile, brandFilter, leads, onRefresh, onNotify }: LeadsViewProps) {
  const [viewMode, setViewMode] = useState<'table' | 'pipeline'>('table');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [sourceFilter, setSourceFilter] = useState<string>('ALL');
  const [showArchived, setShowArchived] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingLead, setEditingLead] = useState<LeadRecord | null>(null);
  const [duplicateWarning, setDuplicateWarning] = useState<LeadRecord | null>(null);
  const [forceSave, setForceSave] = useState(false);
  const [saving, setSaving] = useState(false);

  const [historyLead, setHistoryLead] = useState<LeadRecord | null>(null);
  const [activities, setActivities] = useState<LeadActivityRecord[]>([]);
  const [newNote, setNewNote] = useState('');

  const [archiveTarget, setArchiveTarget] = useState<LeadRecord | null>(null);
  const [convertTarget, setConvertTarget] = useState<LeadRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const allowedWorkspaces: BusinessWorkspaceId[] = useMemo(() => {
    if (profile.role === 'SUPER_ADMIN') return ['UPSKILLS', 'NEXTGEN'];
    return profile.workspaces.filter(
      (w): w is BusinessWorkspaceId => w === 'UPSKILLS' || w === 'NEXTGEN',
    );
  }, [profile]);

  const defaultWs: BusinessWorkspaceId =
    brandFilter === 'ALL' ? allowedWorkspaces[0] || 'UPSKILLS' : brandFilter;

  const [form, setForm] = useState({
    workspaceId: defaultWs,
    fullName: '',
    mobile: '',
    email: '',
    city: '',
    state: '',
    organization: '',
    source: 'Website' as LeadSource,
    campaign: '',
    status: 'New' as LeadStatus,
    interest: '',
    expectedValue: '0',
    notes: '',
    nextFollowUpDate: '',
    assignedName: profile.displayName,
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leads.filter((l) => {
      if (brandFilter !== 'ALL' && l.workspaceId !== brandFilter) return false;
      if (Boolean(l.archived) !== showArchived) return false;
      if (statusFilter !== 'ALL' && l.status !== statusFilter) return false;
      if (sourceFilter !== 'ALL' && l.source !== sourceFilter) return false;
      if (q) {
        const hay = `${l.fullName} ${l.mobile} ${l.email || ''} ${l.organization || ''} ${l.city || ''} ${l.campaign || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leads, brandFilter, showArchived, statusFilter, sourceFilter, search]);

  const openCreate = () => {
    setEditingLead(null);
    setDuplicateWarning(null);
    setForceSave(false);
    setForm({
      workspaceId: defaultWs,
      fullName: '',
      mobile: '',
      email: '',
      city: '',
      state: '',
      organization: '',
      source: 'Website',
      campaign: '',
      status: 'New',
      interest: '',
      expectedValue: '0',
      notes: '',
      nextFollowUpDate: '',
      assignedName: profile.displayName,
    });
    setModalOpen(true);
  };

  const openEdit = (lead: LeadRecord) => {
    setEditingLead(lead);
    setDuplicateWarning(null);
    setForceSave(true);
    setForm({
      workspaceId: lead.workspaceId,
      fullName: lead.fullName,
      mobile: lead.mobile,
      email: lead.email || '',
      city: lead.city || '',
      state: lead.state || '',
      organization: lead.organization || '',
      source: lead.source,
      campaign: lead.campaign || '',
      status: lead.status,
      interest: lead.interest || '',
      expectedValue: String((lead.expectedValueCents || 0) / 100),
      notes: lead.notes || '',
      nextFollowUpDate: lead.nextFollowUpDate || '',
      assignedName: lead.assignedName || profile.displayName,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = leadInputSchema.safeParse({
      ...form,
      expectedValue: form.expectedValue,
    });
    if (!parsed.success) {
      onNotify(parsed.error.issues[0]?.message || 'Check lead form fields.', 'error');
      return;
    }

    const v = parsed.data;
    const normPhone = normalizePhone(v.mobile);
    const normEmail = (v.email || '').trim().toLowerCase();

    if (!editingLead && !forceSave) {
      const dupe = leads.find(
        (l) =>
          !l.archived &&
          l.workspaceId === v.workspaceId &&
          ((normPhone && normalizePhone(l.mobile) === normPhone) ||
            (normEmail && (l.email || '').trim().toLowerCase() === normEmail)),
      );
      if (dupe) {
        setDuplicateWarning(dupe);
        return;
      }
    }

    setSaving(true);
    try {
      const dedupeKey = buildLeadDedupeKey(v.workspaceId, v.mobile, v.email);
      if (editingLead) {
        const ref = doc(db, 'leads', editingLead.id);
        await updateDoc(ref, {
          fullName: v.fullName,
          mobile: v.mobile,
          email: v.email || '',
          city: v.city || '',
          state: v.state || '',
          organization: v.organization || '',
          source: v.source,
          campaign: v.campaign || '',
          status: v.status,
          interest: v.interest || '',
          expectedValueCents: toCents(v.expectedValue),
          notes: v.notes || '',
          nextFollowUpDate: v.nextFollowUpDate || '',
          assignedName: v.assignedName || '',
          dedupeKey,
          version: editingLead.version + 1,
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'leadActivities', generateSafeId('act')), {
          leadId: editingLead.id,
          workspaceId: editingLead.workspaceId,
          type: 'EDITED',
          summary: `Lead details updated`,
          ownerId: profile.uid,
          actorName: profile.displayName,
          createdAt: serverTimestamp(),
        });
        await logAudit({
          workspaceId: editingLead.workspaceId,
          actorId: profile.uid,
          actorName: profile.displayName,
          action: 'LEAD_UPDATED',
          entityType: 'Lead',
          entityId: editingLead.id,
          summary: `Updated lead ${v.fullName}`,
        });
        onNotify('Lead updated.', 'success');
      } else {
        const id = generateSafeId('ld');
        await setDoc(doc(db, 'leads', id), {
          workspaceId: v.workspaceId,
          fullName: v.fullName,
          mobile: v.mobile,
          ...(v.email ? { email: v.email } : {}),
          ...(v.city ? { city: v.city } : {}),
          ...(v.state ? { state: v.state } : {}),
          ...(v.organization ? { organization: v.organization } : {}),
          source: v.source,
          ...(v.campaign ? { campaign: v.campaign } : {}),
          status: v.status,
          ...(v.interest ? { interest: v.interest } : {}),
          expectedValueCents: toCents(v.expectedValue),
          ...(v.notes ? { notes: v.notes } : {}),
          ...(v.nextFollowUpDate ? { nextFollowUpDate: v.nextFollowUpDate } : {}),
          assignedTo: profile.uid,
          assignedName: v.assignedName || profile.displayName,
          dedupeKey,
          version: 1,
          archived: false,
          ownerId: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await setDoc(doc(db, 'leadActivities', generateSafeId('act')), {
          leadId: id,
          workspaceId: v.workspaceId,
          type: 'CREATED',
          summary: `Lead created via ${v.source}`,
          toStatus: v.status,
          ownerId: profile.uid,
          actorName: profile.displayName,
          createdAt: serverTimestamp(),
        });
        await logAudit({
          workspaceId: v.workspaceId,
          actorId: profile.uid,
          actorName: profile.displayName,
          action: 'LEAD_CREATED',
          entityType: 'Lead',
          entityId: id,
          summary: `Created lead ${v.fullName} (${v.workspaceId})`,
        });
        onNotify('Lead added.', 'success');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'leads');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (lead: LeadRecord, newStatus: LeadStatus) => {
    if (lead.status === newStatus) return;
    try {
      await updateLeadStatusWithConcurrency({ lead, newStatus, actor: profile });
      onNotify(`${lead.fullName} moved to ${newStatus}.`, 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const openHistory = async (lead: LeadRecord) => {
    setHistoryLead(lead);
    setActivities([]);
    try {
      const q = query(
        collection(db, 'leadActivities'),
        where('workspaceId', '==', lead.workspaceId),
        where('leadId', '==', lead.id),
        limit(50),
      );
      const snap = await getDocs(q);
      const rows = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<LeadActivityRecord, 'id'>) }))
        .sort((a, b) => {
          const at = a.createdAt && 'seconds' in a.createdAt ? a.createdAt.seconds : 0;
          const bt = b.createdAt && 'seconds' in b.createdAt ? b.createdAt.seconds : 0;
          return bt - at;
        });
      setActivities(rows);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'leadActivities');
    }
  };

  const addNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!historyLead || !newNote.trim()) return;
    try {
      await setDoc(doc(db, 'leadActivities', generateSafeId('act')), {
        leadId: historyLead.id,
        workspaceId: historyLead.workspaceId,
        type: 'NOTE',
        summary: newNote.trim().slice(0, 500),
        ownerId: profile.uid,
        actorName: profile.displayName,
        createdAt: serverTimestamp(),
      });
      setNewNote('');
      await openHistory(historyLead);
      onNotify('Note added.', 'success');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'leadActivities');
    }
  };

  const handleExport = () => {
    downloadCsv(
      `nextgen_leads_${brandFilter.toLowerCase()}.csv`,
      ['Brand', 'Full Name', 'Mobile', 'Email', 'Organization', 'City', 'Source', 'Campaign', 'Status', 'Expected Value', 'Assigned'],
      filtered.map((l) => [
        l.workspaceId,
        l.fullName,
        l.mobile,
        l.email || '',
        l.organization || '',
        l.city || '',
        l.source,
        l.campaign || '',
        l.status,
        (l.expectedValueCents || 0) / 100,
        l.assignedName || '',
      ]),
    );
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        onNotify('CSV must include a header row and at least one lead.', 'error');
        return;
      }
      const headers = lines[0].split(',').map((h) => h.replace(/"/g, '').trim().toLowerCase());
      const idx = (key: string) => headers.findIndex((h) => h.includes(key));
      const nameIdx = idx('name');
      const phoneIdx = idx('mobile') >= 0 ? idx('mobile') : idx('phone');
      const emailIdx = idx('email');
      const srcIdx = idx('source');
      const valIdx = idx('value');
      if (nameIdx < 0 || phoneIdx < 0) {
        onNotify('CSV needs Name and Mobile/Phone columns.', 'error');
        return;
      }
      let imported = 0;
      const rows = lines.slice(1, 51);
      for (const row of rows) {
        const cols = row.split(',').map((c) => c.replace(/^"|"$/g, '').trim());
        const fullName = cols[nameIdx];
        const mobile = cols[phoneIdx];
        if (!fullName || !mobile) continue;
        const sourceRaw = srcIdx >= 0 ? cols[srcIdx] : 'Other';
        const source: LeadSource = LEAD_SOURCES.includes(sourceRaw as LeadSource)
          ? (sourceRaw as LeadSource)
          : 'Other';
        const val = valIdx >= 0 ? Number(cols[valIdx] || 0) : 0;
        const id = generateSafeId('ld');
        await addDoc(collection(db, 'leads'), {
          workspaceId: defaultWs,
          fullName: fullName.slice(0, 120),
          mobile: mobile.slice(0, 30),
          ...(emailIdx >= 0 && cols[emailIdx] ? { email: cols[emailIdx].slice(0, 200) } : {}),
          source,
          status: 'New',
          expectedValueCents: toCents(Number.isFinite(val) ? val : 0),
          assignedTo: profile.uid,
          assignedName: profile.displayName,
          dedupeKey: buildLeadDedupeKey(defaultWs, mobile, emailIdx >= 0 ? cols[emailIdx] : ''),
          version: 1,
          archived: false,
          ownerId: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => setDoc(doc(db, 'leads', id), {
          workspaceId: defaultWs,
          fullName: fullName.slice(0, 120),
          mobile: mobile.slice(0, 30),
          source,
          status: 'New',
          expectedValueCents: toCents(Number.isFinite(val) ? val : 0),
          assignedTo: profile.uid,
          assignedName: profile.displayName,
          dedupeKey: buildLeadDedupeKey(defaultWs, mobile, ''),
          version: 1,
          archived: false,
          ownerId: profile.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }));
        imported++;
      }
      onNotify(`Imported ${imported} lead(s) into ${defaultWs}.`, 'success');
      onRefresh();
    } catch {
      onNotify('Could not import CSV file.', 'error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">Leads Pipeline</h1>
          <p className="text-xs text-slate-500">
            {filtered.length} lead(s) · Duplicate phone/email detection enabled per workspace
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'table' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List className="h-3.5 w-3.5" /> Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('pipeline')}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium ${
                viewMode === 'pipeline' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Kanban className="h-3.5 w-3.5" /> Pipeline
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv"
            className="hidden"
            onChange={handleImportCsv}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Upload className="h-3.5 w-3.5" /> Import CSV
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" /> Export
          </button>
          <button
            type="button"
            onClick={openCreate}
            disabled={allowedWorkspaces.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add lead
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, mobile, email, organization, city..."
            className="w-full rounded-md border border-slate-200 pl-8 pr-3 py-1.5 text-xs focus:border-blue-600 focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="ALL">All statuses</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-700"
        >
          <option value="ALL">All sources</option>
          {LEAD_SOURCES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setShowArchived((v) => !v)}
          className={`rounded-md border px-2.5 py-1.5 text-xs font-medium ${
            showArchived
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          {showArchived ? 'Viewing archived' : 'Active only'}
        </button>
      </div>

      {viewMode === 'table' ? (
        <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
          {filtered.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm font-medium text-slate-900">No leads match your view</p>
              <p className="mt-1 text-xs text-slate-500">
                Add a new lead or adjust your brand and status filters.
              </p>
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 bg-slate-50/70">
                  <th className="px-4 py-2.5 font-medium">Lead</th>
                  <th className="px-3 py-2.5 font-medium">Brand</th>
                  <th className="px-3 py-2.5 font-medium">Contact</th>
                  <th className="px-3 py-2.5 font-medium">Source</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Value</th>
                  <th className="px-4 py-2.5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((lead) => (
                  <tr key={lead.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => openEdit(lead)}
                        className="font-medium text-slate-900 hover:text-blue-700 text-left"
                      >
                        {lead.fullName}
                      </button>
                      <p className="text-slate-500">
                        {lead.organization || lead.interest || '—'}
                      </p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{lead.workspaceId}</td>
                    <td className="px-3 py-2.5">
                      <p className="font-mono tabular-nums text-slate-800">{lead.mobile}</p>
                      <p className="text-slate-500 truncate max-w-[180px]">{lead.email || '—'}</p>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">
                      {lead.source}
                      {lead.campaign ? ` · ${lead.campaign}` : ''}
                    </td>
                    <td className="px-3 py-2.5">
                      <select
                        value={lead.status}
                        onChange={(e) => handleStatusChange(lead, e.target.value as LeadStatus)}
                        disabled={lead.archived}
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800"
                      >
                        {LEAD_STATUSES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                      {formatCurrency(lead.expectedValueCents)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openHistory(lead)}
                          title="Activity history"
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <History className="h-3.5 w-3.5" />
                        </button>
                        {lead.status !== 'Converted' && !lead.archived && (
                          <button
                            type="button"
                            onClick={() => setConvertTarget(lead)}
                            title="Convert to customer/student"
                            className="rounded p-1.5 text-emerald-700 hover:bg-emerald-50"
                          >
                            <ArrowRightCircle className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {!lead.archived && (
                          <button
                            type="button"
                            onClick={() => setArchiveTarget(lead)}
                            title="Archive lead"
                            className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {PIPELINE_COLS.map((stage) => {
            const colLeads = filtered.filter((l) => l.status === stage);
            return (
              <div
                key={stage}
                className="w-64 shrink-0 rounded-lg border border-slate-200 bg-slate-100/70 p-2.5"
              >
                <div className="flex items-center justify-between px-1 pb-2">
                  <span className="text-xs font-semibold text-slate-800">{stage}</span>
                  <span className="font-mono text-xs text-slate-500 tabular-nums">
                    {colLeads.length}
                  </span>
                </div>
                <div className="space-y-2">
                  {colLeads.length === 0 ? (
                    <p className="rounded-md border border-dashed border-slate-300 px-2 py-4 text-center text-[11px] text-slate-400">
                      No leads
                    </p>
                  ) : (
                    colLeads.map((l) => (
                      <div
                        key={l.id}
                        className="rounded-md border border-slate-200 bg-white p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => openEdit(l)}
                            className="text-xs font-medium text-slate-900 hover:text-blue-700 text-left"
                          >
                            {l.fullName}
                          </button>
                          <span className="text-[10px] text-slate-500 shrink-0">{l.workspaceId}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {l.organization || l.interest || l.source}
                        </p>
                        <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                          <span className="font-mono text-[11px] text-slate-800 tabular-nums">
                            {formatCurrency(l.expectedValueCents)}
                          </span>
                          <select
                            value={l.status}
                            onChange={(e) => handleStatusChange(l, e.target.value as LeadStatus)}
                            className="rounded border border-slate-200 px-1.5 py-0.5 text-[10px]"
                          >
                            {LEAD_STATUSES.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingLead ? `Edit lead — ${editingLead.fullName}` : 'Add new lead'}
        subtitle="Validated with duplicate detection inside the selected workspace"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {duplicateWarning && (
            <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <p className="font-semibold">Possible duplicate detected</p>
              <p className="mt-1">
                {duplicateWarning.fullName} ({duplicateWarning.mobile}) already exists in{' '}
                {duplicateWarning.workspaceId} with status {duplicateWarning.status}. Confirm to create anyway.
              </p>
              <button
                type="button"
                onClick={() => setForceSave(true)}
                className="mt-2 font-medium underline"
              >
                Acknowledge and allow saving duplicate
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Brand workspace</span>
              <select
                value={form.workspaceId}
                disabled={Boolean(editingLead)}
                onChange={(e) =>
                  setForm({ ...form, workspaceId: e.target.value as BusinessWorkspaceId })
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                {allowedWorkspaces.map((ws) => (
                  <option key={ws} value={ws}>{ws}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Full name *</span>
              <input
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Mobile number *</span>
              <input
                required
                value={form.mobile}
                onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Email</span>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Organization / Business</span>
              <input
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Interested product/service</span>
              <input
                value={form.interest}
                onChange={(e) => setForm({ ...form, interest: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Lead source</span>
              <select
                value={form.source}
                onChange={(e) => setForm({ ...form, source: e.target.value as LeadSource })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                {LEAD_SOURCES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Campaign tag</span>
              <input
                value={form.campaign}
                onChange={(e) => setForm({ ...form, campaign: e.target.value })}
                placeholder="e.g. Q1-Meta-Bootcamp"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">City</span>
              <input
                value={form.city}
                onChange={(e) => setForm({ ...form, city: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">State</span>
              <input
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Expected value (INR)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={form.expectedValue}
                onChange={(e) => setForm({ ...form, expectedValue: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Status</span>
              <select
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as LeadStatus })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              >
                {LEAD_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Next follow-up date</span>
              <input
                type="date"
                value={form.nextFollowUpDate}
                onChange={(e) => setForm({ ...form, nextFollowUpDate: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-slate-700">Assigned employee</span>
              <input
                value={form.assignedName}
                onChange={(e) => setForm({ ...form, assignedName: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
              />
            </label>
          </div>
          <label className="block text-xs">
            <span className="font-medium text-slate-700">Internal notes</span>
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
              disabled={saving}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {saving ? 'Saving...' : editingLead ? 'Save changes' : 'Create lead'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(historyLead)}
        onClose={() => setHistoryLead(null)}
        title={historyLead ? `Activity — ${historyLead.fullName}` : 'Activity'}
        subtitle={historyLead ? `${historyLead.workspaceId} · Status: ${historyLead.status}` : ''}
      >
        <form onSubmit={addNote} className="flex gap-2 mb-4">
          <input
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
            placeholder="Add an internal note..."
            className="flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-xs"
          />
          <button
            type="submit"
            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
          >
            Add note
          </button>
        </form>
        <ul className="space-y-3">
          {activities.length === 0 ? (
            <p className="text-xs text-slate-500">No activity recorded yet.</p>
          ) : (
            activities.map((a) => (
              <li key={a.id} className="border-b border-slate-100 pb-2.5 text-xs">
                <p className="font-medium text-slate-900">{a.summary}</p>
                <p className="text-slate-500 mt-0.5">
                  {a.type.replace('_', ' ')} · {a.actorName || 'User'} · {formatDateTime(a.createdAt)}
                </p>
              </li>
            ))
          )}
        </ul>
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onCancel={() => setArchiveTarget(null)}
        title="Archive lead?"
        description={
          archiveTarget
            ? `Archive ${archiveTarget.fullName}? The record and its activity history will remain preserved.`
            : ''
        }
        confirmLabel="Archive"
        destructive
        onConfirm={async () => {
          if (!archiveTarget) return;
          await archiveLead(archiveTarget, profile);
          setArchiveTarget(null);
          onNotify('Lead archived.', 'success');
          onRefresh();
        }}
      />

      <ConfirmDialog
        open={Boolean(convertTarget)}
        onCancel={() => setConvertTarget(null)}
        title="Convert lead to contact?"
        description={
          convertTarget
            ? `Convert ${convertTarget.fullName} into a ${convertTarget.workspaceId === 'UPSKILLS' ? 'Student' : 'Client'} contact record? This runs atomically and prevents duplicate conversions.`
            : ''
        }
        confirmLabel="Convert lead"
        onConfirm={async () => {
          if (!convertTarget) return;
          await convertLeadTransaction({ lead: convertTarget, actor: profile });
          setConvertTarget(null);
          onNotify('Lead converted atomically.', 'success');
          onRefresh();
        }}
      />
    </div>
  );
}
