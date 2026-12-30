import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Download,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Search,
} from 'lucide-react';
import {
  BrandFilter,
  BusinessWorkspaceId,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PaymentMethod,
  PaymentRecord,
  PaymentStatus,
  ProjectRecord,
  StudentRecord,
  UserProfile,
} from '../../types/crm';
import {
  downloadCsv,
  formatCurrency,
  generateSafeId,
  paymentInputSchema,
} from '../../lib/validation';
import { recordPaymentTransaction } from '../../lib/crmService';
import { downloadPaymentReceiptPdf } from '../../lib/pdf';
import { ConfirmDialog, Modal } from '../ui/Modal';

interface PaymentsViewProps {
  profile: UserProfile;
  brandFilter: BrandFilter;
  payments: PaymentRecord[];
  students: StudentRecord[];
  projects: ProjectRecord[];
  onRefresh: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function PaymentsView({
  profile,
  brandFilter,
  payments,
  students,
  projects,
  onRefresh,
  onToast,
}: PaymentsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PaymentStatus>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'PAYMENT' | 'REFUND' | 'ADJUSTMENT'>('ALL');
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Form state
  const allowedBrands: BusinessWorkspaceId[] =
    profile.role === 'SUPER_ADMIN'
      ? ['UPSKILLS', 'NEXTGEN']
      : (['UPSKILLS', 'NEXTGEN'] as BusinessWorkspaceId[]).filter((ws) =>
          profile.workspaces.includes(ws),
        );

  const defaultWorkspace: BusinessWorkspaceId =
    brandFilter !== 'ALL' && allowedBrands.includes(brandFilter)
      ? brandFilter
      : allowedBrands[0] || 'UPSKILLS';

  const canWriteFinance =
    profile.role === 'SUPER_ADMIN' ||
    profile.role === 'BRAND_ADMIN' ||
    profile.role === 'SALES_EXECUTIVE' ||
    profile.role === 'PROJECT_MANAGER';

  const [workspaceId, setWorkspaceId] = useState<BusinessWorkspaceId>(defaultWorkspace);
  const [entryType, setEntryType] = useState<'PAYMENT' | 'REFUND' | 'ADJUSTMENT'>('PAYMENT');
  const [relatedType, setRelatedType] = useState<'COURSE' | 'PROJECT' | 'OTHER'>(
    defaultWorkspace === 'UPSKILLS' ? 'COURSE' : 'PROJECT',
  );
  const [relatedId, setRelatedId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [relatedTitle, setRelatedTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('UPI');
  const [status, setStatus] = useState<PaymentStatus>('Successful');
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [referenceNumber, setReferenceNumber] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateSafeId('txn'));

  // Reversal / refund dialog
  const [refundTarget, setRefundTarget] = useState<PaymentRecord | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [confirmRefundOpen, setConfirmRefundOpen] = useState(false);

  const scopedPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return payments.filter((p) => {
      if (brandFilter !== 'ALL' && p.workspaceId !== brandFilter) return false;
      if (statusFilter !== 'ALL' && p.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && p.entryType !== typeFilter) return false;
      if (!q) return true;
      return (
        p.invoiceNumber.toLowerCase().includes(q) ||
        p.customerName.toLowerCase().includes(q) ||
        (p.relatedTitle ?? '').toLowerCase().includes(q) ||
        (p.referenceNumber ?? '').toLowerCase().includes(q)
      );
    });
  }, [payments, brandFilter, statusFilter, typeFilter, search]);

  const metrics = useMemo(() => {
    const relevant = payments.filter((p) =>
      brandFilter === 'ALL' ? true : p.workspaceId === brandFilter,
    );
    let grossCollectedCents = 0;
    let totalRefundedCents = 0;
    let pendingCents = 0;
    let failedCount = 0;

    for (const p of relevant) {
      if (p.status === 'Successful' && p.entryType === 'PAYMENT') {
        grossCollectedCents += p.amountCents;
      } else if (p.status === 'Successful' && p.entryType === 'REFUND') {
        totalRefundedCents += p.amountCents;
      } else if (p.status === 'Pending') {
        pendingCents += p.amountCents;
      } else if (p.status === 'Failed') {
        failedCount += 1;
      }
    }

    return {
      grossCollectedCents,
      totalRefundedCents,
      netRevenueCents: Math.max(0, grossCollectedCents - totalRefundedCents),
      pendingCents,
      failedCount,
    };
  }, [payments, brandFilter]);

  function openNewPayment() {
    const ws =
      brandFilter !== 'ALL' && allowedBrands.includes(brandFilter)
        ? brandFilter
        : allowedBrands[0] || 'UPSKILLS';
    setWorkspaceId(ws);
    setEntryType('PAYMENT');
    setRelatedType(ws === 'UPSKILLS' ? 'COURSE' : 'PROJECT');
    setRelatedId('');
    setCustomerName('');
    setRelatedTitle('');
    setAmount('');
    setMethod('UPI');
    setStatus('Successful');
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setReferenceNumber('');
    setNotes('');
    setIdempotencyKey(generateSafeId('txn'));
    setFormError('');
    setShowRecordModal(true);
  }

  function handleSelectRelated(id: string) {
    setRelatedId(id);
    if (relatedType === 'COURSE') {
      const s = students.find((st) => st.id === id);
      if (s) {
        setCustomerName(s.fullName);
        setRelatedTitle(s.courseTitle || 'Course Admission');
        const remaining = Math.max(0, (s.feeCents - s.paidCents) / 100);
        if (!amount && remaining > 0) setAmount(String(remaining));
      }
    } else if (relatedType === 'PROJECT') {
      const pr = projects.find((p) => p.id === id);
      if (pr) {
        setCustomerName(pr.clientName);
        setRelatedTitle(pr.name);
        const remaining = Math.max(0, (pr.budgetCents - pr.paidCents) / 100);
        if (!amount && remaining > 0) setAmount(String(remaining));
      }
    }
  }

  async function handleSubmitPayment(e: React.FormEvent) {
    e.preventDefault();
    setFormError('');
    const parsed = paymentInputSchema.safeParse({
      workspaceId,
      customerName,
      relatedType,
      relatedId: relatedId || undefined,
      relatedTitle: relatedTitle || undefined,
      entryType,
      amount: Number(amount),
      method,
      status,
      paymentDate,
      referenceNumber: referenceNumber || undefined,
      notes: notes || undefined,
      idempotencyKey,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message || 'Please check the payment details.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await recordPaymentTransaction({
        ...parsed.data,
        actor: profile,
      });
      await onRefresh();
      setShowRecordModal(false);
      if (res.duplicate) {
        onToast('Duplicate submission prevented via idempotency lock.', 'info');
      } else {
        onToast(`Recorded ${res.invoiceNumber} successfully.`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to record payment.';
      setFormError(msg);
      onToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function openRefundModal(payment: PaymentRecord) {
    setRefundTarget(payment);
    setRefundAmount(String(payment.amountCents / 100));
    setRefundReason('');
  }

  async function executeRefund() {
    if (!refundTarget) return;
    const num = Number(refundAmount);
    if (!Number.isFinite(num) || num <= 0 || num * 100 > refundTarget.amountCents) {
      onToast('Refund amount must be positive and cannot exceed the original payment.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await recordPaymentTransaction({
        workspaceId: refundTarget.workspaceId,
        idempotencyKey: generateSafeId('ref'),
        customerName: refundTarget.customerName,
        customerId: refundTarget.customerId,
        relatedType: refundTarget.relatedType,
        relatedId: refundTarget.relatedId,
        relatedTitle: refundTarget.relatedTitle,
        entryType: 'REFUND',
        amount: num,
        method: refundTarget.method,
        status: 'Successful',
        paymentDate: new Date().toISOString().slice(0, 10),
        referenceNumber: `REV-${refundTarget.invoiceNumber}`,
        originalPaymentId: refundTarget.id,
        notes: refundReason.trim() || `Reversal of ${refundTarget.invoiceNumber}`,
        actor: profile,
      });
      await onRefresh();
      setConfirmRefundOpen(false);
      setRefundTarget(null);
      onToast(`Refund entry ${res.invoiceNumber} appended to ledger.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Unable to issue refund.', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  function handleExportCsv() {
    downloadCsv(
      `nextgen_crm_payments_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Invoice',
        'Workspace',
        'Type',
        'Customer',
        'Related',
        'Amount (INR)',
        'Method',
        'Status',
        'Date',
        'Reference',
        'Recorded By',
      ],
      scopedPayments.map((p) => [
        p.invoiceNumber,
        p.workspaceId,
        p.entryType,
        p.customerName,
        p.relatedTitle || '',
        (p.amountCents / 100).toFixed(2),
        p.method,
        p.status,
        p.paymentDate,
        p.referenceNumber || '',
        p.recordedByName || '',
      ]),
    );
    onToast('Ledger exported to CSV.', 'success');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Payments & Immutable Ledger</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Append-only financial records protected by idempotency keys. Corrections create reversal entries.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export CSV
          </button>
          {canWriteFinance && allowedBrands.length > 0 && (
            <button
              type="button"
              onClick={openNewPayment}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
            >
              <Plus className="h-3.5 w-3.5" />
              Record Payment
            </button>
          )}
        </div>
      </div>

      {/* Live Financial Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Net Revenue</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {formatCurrency(metrics.netRevenueCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Collected minus refunds</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Gross Collected</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {formatCurrency(metrics.grossCollectedCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Successful incoming entries</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Refunds Issued</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-rose-700 tabular-nums">
            {formatCurrency(metrics.totalRefundedCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Reversal ledger entries</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Pending (Excluded)</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {formatCurrency(metrics.pendingCents)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Not counted in revenue · {metrics.failedCount} failed
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice, customer, reference, or linked item..."
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'ALL' | 'PAYMENT' | 'REFUND' | 'ADJUSTMENT')}
          className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="ALL">All Types</option>
          <option value="PAYMENT">Payments</option>
          <option value="REFUND">Refunds</option>
          <option value="ADJUSTMENT">Adjustments</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PaymentStatus)}
          className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="ALL">All Statuses</option>
          {PAYMENT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* Ledger Table */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Brand</th>
                <th className="px-4 py-3">Customer / Item</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedPayments.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
                    No ledger entries match your current filter. Record a payment to get started.
                  </td>
                </tr>
              ) : (
                scopedPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-slate-900">
                        {p.entryType === 'REFUND' ? (
                          <ArrowUpRight className="h-3.5 w-3.5 text-rose-600" />
                        ) : (
                          <ArrowDownLeft className="h-3.5 w-3.5 text-emerald-600" />
                        )}
                        {p.invoiceNumber}
                      </div>
                      {p.originalPaymentId && (
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          Reversal of {p.referenceNumber || p.originalPaymentId}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {p.paymentDate}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {p.workspaceId === 'UPSKILLS' ? 'UpSkills' : 'NextGen'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{p.customerName}</div>
                      <div className="text-xs text-slate-500">
                        {p.relatedTitle || p.entryType}
                        {p.referenceNumber ? ` · Ref: ${p.referenceNumber}` : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.method}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold ${
                          p.status === 'Successful'
                            ? p.entryType === 'REFUND'
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                            : p.status === 'Pending'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                        }`}
                      >
                        {p.entryType === 'REFUND' ? 'Refund' : p.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums whitespace-nowrap">
                      <span className={p.entryType === 'REFUND' ? 'text-rose-700' : 'text-slate-900'}>
                        {p.entryType === 'REFUND' ? '-' : ''}
                        {formatCurrency(p.amountCents)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => downloadPaymentReceiptPdf(p)}
                          title="Download PDF Receipt"
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        {canWriteFinance && p.entryType === 'PAYMENT' && p.status === 'Successful' && (
                          <button
                            type="button"
                            onClick={() => openRefundModal(p)}
                            title="Issue Refund Entry"
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                          >
                            <RotateCcw className="h-3 w-3" />
                            Refund
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Record Payment Modal */}
      <Modal
        open={showRecordModal}
        onClose={() => setShowRecordModal(false)}
        title="Record Ledger Entry"
        subtitle="Each entry is immutable and protected against double submission."
      >
        <form onSubmit={handleSubmitPayment} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Workspace</label>
              <select
                value={workspaceId}
                onChange={(e) => {
                  const ws = e.target.value as BusinessWorkspaceId;
                  setWorkspaceId(ws);
                  setRelatedType(ws === 'UPSKILLS' ? 'COURSE' : 'PROJECT');
                  setRelatedId('');
                }}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {allowedBrands.map((ws) => (
                  <option key={ws} value={ws}>
                    {ws === 'UPSKILLS' ? 'UpSkills by NextGen' : 'NextGen Web Services'}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Entry Type</label>
              <select
                value={entryType}
                onChange={(e) =>
                  setEntryType(e.target.value as 'PAYMENT' | 'REFUND' | 'ADJUSTMENT')
                }
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="PAYMENT">Incoming Payment</option>
                <option value="ADJUSTMENT">Ledger Adjustment</option>
                <option value="REFUND">Refund Entry</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Link To</label>
              <select
                value={relatedType}
                onChange={(e) => {
                  setRelatedType(e.target.value as 'COURSE' | 'PROJECT' | 'OTHER');
                  setRelatedId('');
                }}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="COURSE">Student / Course Admission</option>
                <option value="PROJECT">Client Project</option>
                <option value="OTHER">Other / General Invoice</option>
              </select>
            </div>
            {relatedType === 'COURSE' && (
              <div>
                <label className="block text-xs font-medium text-slate-700">Select Student</label>
                <select
                  value={relatedId}
                  onChange={(e) => handleSelectRelated(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="">Choose student...</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} — Due {formatCurrency(Math.max(0, s.feeCents - s.paidCents))}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {relatedType === 'PROJECT' && (
              <div>
                <label className="block text-xs font-medium text-slate-700">Select Project</label>
                <select
                  value={relatedId}
                  onChange={(e) => handleSelectRelated(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
                >
                  <option value="">Choose project...</option>
                  {projects.map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name} — Due {formatCurrency(Math.max(0, pr.budgetCents - pr.paidCents))}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Customer / Client Name *</label>
              <input
                type="text"
                required
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Description / Title</label>
              <input
                type="text"
                value={relatedTitle}
                onChange={(e) => setRelatedTitle(e.target.value)}
                placeholder="e.g., Full-Stack Cohort Fee"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Amount (INR) *</label>
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Method</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as PaymentStatus)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {PAYMENT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-700">Payment Date *</label>
              <input
                type="date"
                required
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">UTR / Reference No.</label>
              <input
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="Transaction reference"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Idempotency Key (prevents duplicate charges)
            </label>
            <input
              type="text"
              required
              value={idempotencyKey}
              onChange={(e) => setIdempotencyKey(e.target.value.replace(/[^a-zA-Z0-9_-]/g, ''))}
              className="mt-1 w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-600 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowRecordModal(false)}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {submitting ? 'Recording...' : 'Record Entry'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Refund Entry Modal */}
      <Modal
        open={Boolean(refundTarget) && !confirmRefundOpen}
        onClose={() => setRefundTarget(null)}
        title={`Issue Refund — ${refundTarget?.invoiceNumber ?? ''}`}
        subtitle="Creates a new linked reversal entry while keeping the original record intact."
        maxWidth="max-w-md"
      >
        {refundTarget && (
          <div className="space-y-4">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              Original payment from <span className="font-semibold text-slate-900">{refundTarget.customerName}</span>:{' '}
              <span className="font-mono font-semibold text-slate-900">
                {formatCurrency(refundTarget.amountCents)}
              </span>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Refund Amount (INR)</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                max={refundTarget.amountCents / 100}
                value={refundAmount}
                onChange={(e) => setRefundAmount(e.target.value)}
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Reason</label>
              <textarea
                rows={2}
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                placeholder="Reason for reversal"
                className="mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRefundTarget(null)}
                className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setConfirmRefundOpen(true)}
                className="rounded-md bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-700"
              >
                Continue to Confirm
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmRefundOpen}
        onCancel={() => setConfirmRefundOpen(false)}
        onConfirm={executeRefund}
        title="Confirm Immutable Refund Entry"
        description={`This will append a refund entry of ${formatCurrency(Math.round(Number(refundAmount || 0) * 100))} for ${refundTarget?.customerName ?? ''} and adjust linked balances.`}
        confirmLabel="Issue Refund"
        destructive
        loading={submitting}
      />
    </div>
  );
}
