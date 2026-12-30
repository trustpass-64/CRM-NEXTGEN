import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { FileDown, FileText, Plus, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import { logAudit } from '../../lib/crmService';
import { downloadQuotationPdf } from '../../lib/pdf';
import { createGoogleDocWithContent } from '../../lib/workspaceApi';
import { formatCurrency, generateSafeId, projectInputSchema, toCents } from '../../lib/validation';
import {
  AgreementRecord,
  PROJECT_STATUSES,
  ProjectRecord,
  ProjectStatus,
  QUOTATION_STATUSES,
  QuotationRecord,
  QuotationStatus,
  TaskRecord,
  UserProfile,
} from '../../types/crm';
import { Modal } from '../ui/Modal';

interface NextGenViewProps {
  profile: UserProfile;
  quotations: QuotationRecord[];
  agreements: AgreementRecord[];
  projects: ProjectRecord[];
  tasks: TaskRecord[];
  onRefresh: () => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function NextGenView({
  profile,
  quotations,
  agreements,
  projects,
  tasks,
  onRefresh,
  onNotify,
}: NextGenViewProps) {
  const [tab, setTab] = useState<'projects' | 'tasks' | 'quotations' | 'agreements'>('projects');
  const [projectOpen, setProjectOpen] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [agreementOpen, setAgreementOpen] = useState(false);

  const [projectForm, setProjectForm] = useState({
    name: '',
    clientName: '',
    description: '',
    status: 'Planning' as ProjectStatus,
    budget: '50000',
    progressPercent: '0',
    startDate: new Date().toISOString().slice(0, 10),
    deadline: '',
  });
  const [taskForm, setTaskForm] = useState({
    projectId: '',
    title: '',
    description: '',
    priority: 'Medium' as 'Low' | 'Medium' | 'High' | 'Urgent',
    assigneeName: profile.displayName,
    deadline: '',
  });
  const [quoteForm, setQuoteForm] = useState({
    clientName: '',
    discount: '0',
    taxPercent: '18',
    validUntil: '',
    notes: '',
    items: [{ description: 'Custom Web Application Development', qty: 1, unitPrice: 50000 }],
  });
  const [agreementForm, setAgreementForm] = useState({
    title: '',
    clientName: '',
    projectId: '',
    startDate: new Date().toISOString().slice(0, 10),
    expiryDate: '',
    status: 'Draft' as 'Draft' | 'Sent' | 'Signed' | 'Expired',
  });

  const saveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = projectInputSchema.safeParse({
      ...projectForm,
      budget: projectForm.budget,
      progressPercent: projectForm.progressPercent,
    });
    if (!parsed.success) {
      onNotify(parsed.error.issues[0]?.message || 'Check project fields.', 'error');
      return;
    }
    try {
      const id = generateSafeId('prj');
      await setDoc(doc(db, 'projects', id), {
        workspaceId: 'NEXTGEN',
        name: parsed.data.name,
        clientName: parsed.data.clientName,
        ...(parsed.data.description ? { description: parsed.data.description } : {}),
        status: parsed.data.status,
        budgetCents: toCents(parsed.data.budget),
        paidCents: 0,
        paymentStatus: 'Unpaid',
        progressPercent: parsed.data.progressPercent,
        ...(parsed.data.startDate ? { startDate: parsed.data.startDate } : {}),
        ...(parsed.data.deadline ? { deadline: parsed.data.deadline } : {}),
        assignedTeam: [profile.displayName],
        version: 1,
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await logAudit({
        workspaceId: 'NEXTGEN',
        actorId: profile.uid,
        actorName: profile.displayName,
        action: 'PROJECT_CREATED',
        entityType: 'Project',
        entityId: id,
        summary: `Created project ${parsed.data.name} for ${parsed.data.clientName}`,
      });
      setProjectOpen(false);
      onNotify('Project created.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'projects');
    }
  };

  const updateProjectStatus = async (project: ProjectRecord, status: ProjectStatus) => {
    try {
      await updateDoc(doc(db, 'projects', project.id), {
        status,
        ...(status === 'Completed' ? { progressPercent: 100 } : {}),
        version: project.version + 1,
        updatedAt: serverTimestamp(),
      });
      onNotify('Project status updated.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `projects/${project.id}`);
    }
  };

  const saveTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const project = projects.find((p) => p.id === taskForm.projectId);
    if (!project) {
      onNotify('Select a project.', 'error');
      return;
    }
    try {
      const id = generateSafeId('tsk');
      await setDoc(doc(db, 'tasks', id), {
        workspaceId: 'NEXTGEN',
        projectId: project.id,
        projectName: project.name,
        title: taskForm.title.trim().slice(0, 180),
        ...(taskForm.description.trim() ? { description: taskForm.description.trim().slice(0, 1500) } : {}),
        priority: taskForm.priority,
        status: 'Todo',
        assigneeName: taskForm.assigneeName.trim().slice(0, 120),
        ...(taskForm.deadline ? { deadline: taskForm.deadline } : {}),
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setTaskOpen(false);
      onNotify('Task assigned.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'tasks');
    }
  };

  const saveQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = quoteForm.items
      .filter((i) => i.description.trim())
      .map((i) => ({
        description: i.description.trim().slice(0, 200),
        qty: Number(i.qty) || 1,
        unitPriceCents: toCents(i.unitPrice),
      }));
    if (items.length === 0) {
      onNotify('Add at least one line item.', 'error');
      return;
    }
    const subtotalCents = items.reduce((s, i) => s + Math.round(i.qty * i.unitPriceCents), 0);
    const discountCents = toCents(quoteForm.discount);
    const taxable = Math.max(0, subtotalCents - discountCents);
    const taxCents = Math.round((taxable * (Number(quoteForm.taxPercent) || 0)) / 100);
    const totalCents = taxable + taxCents;
    const id = generateSafeId('quo');
    const quoteNumber = `QT-NGW-${new Date().getFullYear()}-${id.slice(-5).toUpperCase()}`;

    try {
      await setDoc(doc(db, 'quotations', id), {
        workspaceId: 'NEXTGEN',
        quoteNumber,
        clientName: quoteForm.clientName.trim().slice(0, 140),
        items,
        subtotalCents,
        discountCents,
        taxCents,
        totalCents,
        status: 'Draft',
        ...(quoteForm.validUntil ? { validUntil: quoteForm.validUntil } : {}),
        ...(quoteForm.notes.trim() ? { notes: quoteForm.notes.trim().slice(0, 1500) } : {}),
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setQuoteOpen(false);
      onNotify(`Quotation ${quoteNumber} created.`, 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'quotations');
    }
  };

  const generateQuoteDoc = async (q: QuotationRecord) => {
    try {
      const body = [
        `NEXTGEN WEB SERVICES — PROPOSAL & QUOTATION`,
        `Quotation: ${q.quoteNumber}`,
        `Client: ${q.clientName}`,
        `Status: ${q.status}`,
        `Valid Until: ${q.validUntil || '30 days'}`,
        '',
        'SCOPE & PRICING:',
        ...q.items.map(
          (i) => `- ${i.description} (Qty ${i.qty}) — ${formatCurrency(Math.round(i.qty * i.unitPriceCents))}`,
        ),
        '',
        `Total: ${formatCurrency(q.totalCents)}`,
        q.notes ? `\nNotes: ${q.notes}` : '',
      ].join('\n');
      const created = await createGoogleDocWithContent(`${q.quoteNumber} - ${q.clientName}`, body);
      await updateDoc(doc(db, 'quotations', q.id), {
        docUrl: created.url,
        updatedAt: serverTimestamp(),
      });
      onNotify('Google Doc proposal generated.', 'success');
      onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create Google Doc.', 'error');
    }
  };

  const saveAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const id = generateSafeId('agr');
      await setDoc(doc(db, 'agreements', id), {
        workspaceId: 'NEXTGEN',
        title: agreementForm.title.trim().slice(0, 180),
        clientName: agreementForm.clientName.trim().slice(0, 140),
        ...(agreementForm.projectId ? { projectId: agreementForm.projectId } : {}),
        ...(agreementForm.startDate ? { startDate: agreementForm.startDate } : {}),
        ...(agreementForm.expiryDate ? { expiryDate: agreementForm.expiryDate } : {}),
        status: agreementForm.status,
        ownerId: profile.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setAgreementOpen(false);
      onNotify('Agreement saved.', 'success');
      onRefresh();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'agreements');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            NextGen Web Services
          </h1>
          <p className="text-xs text-slate-500">
            Client proposals, agreements, delivery projects, and tasks
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setQuoteOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Quotation</button>
          <button type="button" onClick={() => setAgreementOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Agreement</button>
          <button type="button" onClick={() => setTaskOpen(true)} className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> Task</button>
          <button type="button" onClick={() => setProjectOpen(true)} className="rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> New project</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1 w-fit">
        {([
          ['projects', `Projects (${projects.length})`],
          ['tasks', `Tasks (${tasks.length})`],
          ['quotations', `Quotations (${quotations.length})`],
          ['agreements', `Agreements (${agreements.length})`],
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
        {tab === 'projects' && (
          projects.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No projects yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Project</th>
                  <th className="px-3 py-2.5 font-medium">Client</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Budget / Paid</th>
                  <th className="px-3 py-2.5 font-medium text-right">Progress</th>
                  <th className="px-4 py-2.5 font-medium">Deadline</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {projects.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{p.name}</td>
                    <td className="px-3 py-2.5 text-slate-700">{p.clientName}</td>
                    <td className="px-3 py-2.5">
                      <select
                        value={p.status}
                        onChange={(e) => updateProjectStatus(p, e.target.value as ProjectStatus)}
                        className="rounded border border-slate-200 px-2 py-1 text-xs"
                      >
                        {PROJECT_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {formatCurrency(p.paidCents)} <span className="text-slate-400">/ {formatCurrency(p.budgetCents)}</span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">{p.progressPercent}%</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{p.deadline || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'tasks' && (
          tasks.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No tasks assigned yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Task</th>
                  <th className="px-3 py-2.5 font-medium">Project</th>
                  <th className="px-3 py-2.5 font-medium">Assignee</th>
                  <th className="px-3 py-2.5 font-medium">Priority</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tasks.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{t.title}</td>
                    <td className="px-3 py-2.5 text-slate-700">{t.projectName || t.projectId}</td>
                    <td className="px-3 py-2.5 text-slate-600">{t.assigneeName || '—'}</td>
                    <td className="px-3 py-2.5 text-slate-700">{t.priority}</td>
                    <td className="px-4 py-2.5">
                      <select
                        value={t.status}
                        onChange={async (e) => {
                          await updateDoc(doc(db, 'tasks', t.id), {
                            status: e.target.value,
                            updatedAt: serverTimestamp(),
                          });
                          onRefresh();
                        }}
                        className="rounded border border-slate-200 px-2 py-1 text-xs"
                      >
                        <option value="Todo">Todo</option>
                        <option value="In Progress">In Progress</option>
                        <option value="Review">Review</option>
                        <option value="Done">Done</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'quotations' && (
          quotations.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No quotations created yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Quote #</th>
                  <th className="px-3 py-2.5 font-medium">Client</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium text-right">Total</th>
                  <th className="px-4 py-2.5 font-medium text-right">Export</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {quotations.map((q) => (
                  <tr key={q.id}>
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-900">{q.quoteNumber}</td>
                    <td className="px-3 py-2.5 text-slate-700">{q.clientName}</td>
                    <td className="px-3 py-2.5">
                      <select
                        value={q.status}
                        onChange={async (e) => {
                          await updateDoc(doc(db, 'quotations', q.id), {
                            status: e.target.value as QuotationStatus,
                            updatedAt: serverTimestamp(),
                          });
                          onRefresh();
                        }}
                        className="rounded border border-slate-200 px-2 py-1 text-xs"
                      >
                        {QUOTATION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">{formatCurrency(q.totalCents)}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                      <button type="button" onClick={() => downloadQuotationPdf(q)} className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-100"><FileDown className="h-3 w-3" /> PDF</button>
                      <button type="button" onClick={() => generateQuoteDoc(q)} className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] text-blue-700 hover:bg-blue-100"><FileText className="h-3 w-3" /> Google Doc</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === 'agreements' && (
          agreements.length === 0 ? <p className="p-8 text-center text-xs text-slate-500">No agreements tracked yet.</p> : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-slate-500">
                  <th className="px-4 py-2.5 font-medium">Title</th>
                  <th className="px-3 py-2.5 font-medium">Client</th>
                  <th className="px-3 py-2.5 font-medium">Dates</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {agreements.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{a.title}</td>
                    <td className="px-3 py-2.5 text-slate-700">{a.clientName}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-600">{a.startDate || '—'} → {a.expiryDate || '—'}</td>
                    <td className="px-4 py-2.5 text-slate-700">{a.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>

      {/* Modals */}
      <Modal open={projectOpen} onClose={() => setProjectOpen(false)} title="Create client project">
        <form onSubmit={saveProject} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Project name *</span><input required value={projectForm.name} onChange={(e) => setProjectForm({ ...projectForm, name: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Client name *</span><input required value={projectForm.clientName} onChange={(e) => setProjectForm({ ...projectForm, clientName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Budget (INR)</span><input type="number" min="0" value={projectForm.budget} onChange={(e) => setProjectForm({ ...projectForm, budget: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Deadline</span><input type="date" value={projectForm.deadline} onChange={(e) => setProjectForm({ ...projectForm, deadline: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
          </div>
          <label className="block text-xs"><span className="font-medium text-slate-700">Description</span><textarea rows={3} value={projectForm.description} onChange={(e) => setProjectForm({ ...projectForm, description: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setProjectOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Create project</button></div>
        </form>
      </Modal>

      <Modal open={taskOpen} onClose={() => setTaskOpen(false)} title="Assign project task">
        <form onSubmit={saveTask} className="space-y-3">
          <label className="block text-xs"><span className="font-medium text-slate-700">Project *</span><select required value={taskForm.projectId} onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option value="">Select project...</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label className="block text-xs"><span className="font-medium text-slate-700">Task title *</span><input required value={taskForm.title} onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Priority</span><select value={taskForm.priority} onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value as 'Low' | 'Medium' | 'High' | 'Urgent' })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option>Low</option><option>Medium</option><option>High</option><option>Urgent</option></select></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Assignee</span><input value={taskForm.assigneeName} onChange={(e) => setTaskForm({ ...taskForm, assigneeName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setTaskOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Create task</button></div>
        </form>
      </Modal>

      <Modal open={quoteOpen} onClose={() => setQuoteOpen(false)} title="Create quotation" maxWidth="max-w-2xl">
        <form onSubmit={saveQuote} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Client name *</span><input required value={quoteForm.clientName} onChange={(e) => setQuoteForm({ ...quoteForm, clientName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Valid until</span><input type="date" value={quoteForm.validUntil} onChange={(e) => setQuoteForm({ ...quoteForm, validUntil: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">Services & pricing</span>
              <button
                type="button"
                onClick={() =>
                  setQuoteForm({
                    ...quoteForm,
                    items: [...quoteForm.items, { description: '', qty: 1, unitPrice: 0 }],
                  })
                }
                className="text-xs font-medium text-blue-700 hover:underline"
              >
                + Add line
              </button>
            </div>
            {quoteForm.items.map((item, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <input
                  required
                  placeholder="Service description"
                  value={item.description}
                  onChange={(e) => {
                    const next = [...quoteForm.items];
                    next[idx] = { ...next[idx], description: e.target.value };
                    setQuoteForm({ ...quoteForm, items: next });
                  }}
                  className="col-span-6 rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  min="1"
                  value={item.qty}
                  onChange={(e) => {
                    const next = [...quoteForm.items];
                    next[idx] = { ...next[idx], qty: Number(e.target.value) };
                    setQuoteForm({ ...quoteForm, items: next });
                  }}
                  className="col-span-2 rounded-md border border-slate-300 px-2 py-1.5 text-xs font-mono"
                />
                <input
                  type="number"
                  min="0"
                  value={item.unitPrice}
                  onChange={(e) => {
                    const next = [...quoteForm.items];
                    next[idx] = { ...next[idx], unitPrice: Number(e.target.value) };
                    setQuoteForm({ ...quoteForm, items: next });
                  }}
                  className="col-span-3 rounded-md border border-slate-300 px-2 py-1.5 text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() =>
                    setQuoteForm({
                      ...quoteForm,
                      items: quoteForm.items.filter((_, i) => i !== idx),
                    })
                  }
                  disabled={quoteForm.items.length === 1}
                  className="col-span-1 text-slate-400 hover:text-red-600 disabled:opacity-30"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Discount (INR)</span><input type="number" min="0" value={quoteForm.discount} onChange={(e) => setQuoteForm({ ...quoteForm, discount: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Tax / GST (%)</span><input type="number" min="0" max="100" value={quoteForm.taxPercent} onChange={(e) => setQuoteForm({ ...quoteForm, taxPercent: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setQuoteOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Save quotation</button></div>
        </form>
      </Modal>

      <Modal open={agreementOpen} onClose={() => setAgreementOpen(false)} title="Track client agreement">
        <form onSubmit={saveAgreement} className="space-y-3">
          <label className="block text-xs"><span className="font-medium text-slate-700">Agreement title *</span><input required value={agreementForm.title} onChange={(e) => setAgreementForm({ ...agreementForm, title: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          <label className="block text-xs"><span className="font-medium text-slate-700">Client name *</span><input required value={agreementForm.clientName} onChange={(e) => setAgreementForm({ ...agreementForm, clientName: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs" /></label>
          <div className="grid grid-cols-3 gap-3">
            <label className="block text-xs"><span className="font-medium text-slate-700">Start date</span><input type="date" value={agreementForm.startDate} onChange={(e) => setAgreementForm({ ...agreementForm, startDate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Expiry date</span><input type="date" value={agreementForm.expiryDate} onChange={(e) => setAgreementForm({ ...agreementForm, expiryDate: e.target.value })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono" /></label>
            <label className="block text-xs"><span className="font-medium text-slate-700">Status</span><select value={agreementForm.status} onChange={(e) => setAgreementForm({ ...agreementForm, status: e.target.value as 'Draft' | 'Sent' | 'Signed' | 'Expired' })} className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-xs"><option>Draft</option><option>Sent</option><option>Signed</option><option>Expired</option></select></label>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200"><button type="button" onClick={() => setAgreementOpen(false)} className="rounded-md border border-slate-300 px-4 py-2 text-xs">Cancel</button><button type="submit" className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white">Save agreement</button></div>
        </form>
      </Modal>
    </div>
  );
}
