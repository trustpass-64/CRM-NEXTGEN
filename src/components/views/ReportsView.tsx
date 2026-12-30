import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, FileSpreadsheet, ExternalLink } from 'lucide-react';
import {
  BrandFilter,
  LeadRecord,
  PaymentRecord,
  ProjectRecord,
  StudentRecord,
} from '../../types/crm';
import { downloadCsv, formatCurrency } from '../../lib/validation';
import { downloadSummaryReportPdf } from '../../lib/pdf';
import { exportReportToGoogleSheet, WorkspaceAuthError } from '../../lib/workspaceApi';
import { ConfirmDialog } from '../ui/Modal';

interface ReportsViewProps {
  brandFilter: BrandFilter;
  leads: LeadRecord[];
  payments: PaymentRecord[];
  students: StudentRecord[];
  projects: ProjectRecord[];
  onReconnectWorkspace: () => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error' | 'info') => void;
}

export function ReportsView({
  brandFilter,
  leads,
  payments,
  students,
  projects,
  onReconnectWorkspace,
  onToast,
}: ReportsViewProps) {
  const [confirmSheetsOpen, setConfirmSheetsOpen] = useState(false);
  const [exportingSheets, setExportingSheets] = useState(false);
  const [lastSheetUrl, setLastSheetUrl] = useState<string | null>(null);

  const filteredLeads = useMemo(
    () =>
      leads.filter((l) => !l.archived && (brandFilter === 'ALL' || l.workspaceId === brandFilter)),
    [leads, brandFilter],
  );
  const filteredPayments = useMemo(
    () => payments.filter((p) => brandFilter === 'ALL' || p.workspaceId === brandFilter),
    [payments, brandFilter],
  );

  const sourcePerformance = useMemo(() => {
    const map: Record<string, { source: string; total: number; converted: number; value: number }> = {};
    for (const l of filteredLeads) {
      if (!map[l.source]) {
        map[l.source] = { source: l.source, total: 0, converted: 0, value: 0 };
      }
      map[l.source].total += 1;
      if (l.status === 'Converted') map[l.source].converted += 1;
      map[l.source].value += l.expectedValueCents / 100;
    }
    return Object.values(map).map((row) => ({
      ...row,
      rate: row.total > 0 ? Math.round((row.converted / row.total) * 100) : 0,
    }));
  }, [filteredLeads]);

  const brandRevenue = useMemo(() => {
    const totals: Record<string, { brand: string; collected: number; refunded: number; pending: number }> = {
      UPSKILLS: { brand: 'UpSkills', collected: 0, refunded: 0, pending: 0 },
      NEXTGEN: { brand: 'NextGen Web', collected: 0, refunded: 0, pending: 0 },
    };
    for (const p of filteredPayments) {
      const bucket = totals[p.workspaceId];
      if (!bucket) continue;
      if (p.status === 'Successful' && p.entryType === 'PAYMENT') {
        bucket.collected += p.amountCents / 100;
      } else if (p.status === 'Successful' && p.entryType === 'REFUND') {
        bucket.refunded += p.amountCents / 100;
      } else if (p.status === 'Pending') {
        bucket.pending += p.amountCents / 100;
      }
    }
    return Object.values(totals);
  }, [filteredPayments]);

  const projectStatusRows = useMemo(() => {
    if (brandFilter === 'UPSKILLS') return [];
    const map: Record<string, number> = {};
    for (const pr of projects) {
      map[pr.status] = (map[pr.status] || 0) + 1;
    }
    return Object.entries(map).map(([status, count]) => ({ status, count }));
  }, [projects, brandFilter]);

  const courseBreakdown = useMemo(() => {
    if (brandFilter === 'NEXTGEN') return [];
    const map: Record<
      string,
      { course: string; students: number; feeCents: number; paidCents: number }
    > = {};
    for (const s of students) {
      const key = s.courseTitle || 'Unassigned Course';
      if (!map[key]) {
        map[key] = { course: key, students: 0, feeCents: 0, paidCents: 0 };
      }
      map[key].students += 1;
      map[key].feeCents += s.feeCents;
      map[key].paidCents += s.paidCents;
    }
    return Object.values(map);
  }, [students, brandFilter]);

  const reportHeaders = ['Lead Source', 'Total Leads', 'Converted', 'Conversion %', 'Pipeline Value (INR)'];
  const reportRows = sourcePerformance.map((r) => [
    r.source,
    r.total,
    r.converted,
    `${r.rate}%`,
    r.value.toFixed(2),
  ]);

  async function handleExportSheets() {
    setExportingSheets(true);
    try {
      const res = await exportReportToGoogleSheet(
        `NextGen CRM Report — ${brandFilter} (${new Date().toISOString().slice(0, 10)})`,
        reportHeaders,
        reportRows,
      );
      setLastSheetUrl(res.spreadsheetUrl);
      setConfirmSheetsOpen(false);
      onToast('Exported live report to Google Sheets.', 'success');
    } catch (err) {
      if (err instanceof WorkspaceAuthError) {
        await onReconnectWorkspace();
      } else {
        onToast(err instanceof Error ? err.message : 'Unable to export to Google Sheets.', 'error');
      }
      setConfirmSheetsOpen(false);
    } finally {
      setExportingSheets(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Reports & Analytics</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Live aggregates calculated directly from authorized Firestore records ({brandFilter}).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              downloadCsv(
                `nextgen_source_report_${new Date().toISOString().slice(0, 10)}.csv`,
                reportHeaders,
                reportRows,
              );
              onToast('CSV report downloaded.', 'success');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              downloadSummaryReportPdf('Lead Conversion Summary', reportHeaders, reportRows);
              onToast('PDF report downloaded.', 'success');
            }}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => setConfirmSheetsOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Export to Google Sheets
          </button>
        </div>
      </div>

      {lastSheetUrl && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <span>Google Sheet created with your live report.</span>
          <a
            href={lastSheetUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:underline"
          >
            Open Sheet <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Revenue by Brand (INR)</h2>
          <p className="mt-0.5 text-xs text-slate-500">Collected payments, refunds, and pending balances</p>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={brandRevenue}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="brand" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="collected" name="Collected" fill="#1D4ED8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="refunded" name="Refunded" fill="#DC2626" radius={[4, 4, 0, 0]} />
                <Bar dataKey="pending" name="Pending" fill="#D97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Lead Source Conversion</h2>
          <p className="mt-0.5 text-xs text-slate-500">Total leads vs converted by acquisition channel</p>
          <div className="mt-4 h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sourcePerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="source" tick={{ fontSize: 11 }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                <Tooltip />
                <Bar dataKey="total" name="Total Leads" fill="#64748B" radius={[4, 4, 0, 0]} />
                <Bar dataKey="converted" name="Converted" fill="#059669" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Course Admissions Breakdown */}
      {brandFilter !== 'NEXTGEN' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">UpSkills Course Fee Collection</h2>
          </div>
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-2.5">Course</th>
                <th className="px-4 py-2.5 text-right">Students</th>
                <th className="px-4 py-2.5 text-right">Total Fees</th>
                <th className="px-4 py-2.5 text-right">Collected</th>
                <th className="px-4 py-2.5 text-right">Outstanding</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {courseBreakdown.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                    No student enrollments recorded yet.
                  </td>
                </tr>
              ) : (
                courseBreakdown.map((c) => (
                  <tr key={c.course}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{c.course}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{c.students}</td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">
                      {formatCurrency(c.feeCents)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-emerald-700">
                      {formatCurrency(c.paidCents)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-amber-700">
                      {formatCurrency(Math.max(0, c.feeCents - c.paidCents))}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Project Status Breakdown */}
      {brandFilter !== 'UPSKILLS' && (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-sm font-semibold text-slate-900">NextGen Project Distribution</h2>
          </div>
          <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-3 lg:grid-cols-5">
            {projectStatusRows.length === 0 ? (
              <p className="col-span-full py-4 text-center text-xs text-slate-500">
                No web service projects recorded yet.
              </p>
            ) : (
              projectStatusRows.map((r) => (
                <div key={r.status} className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <div className="text-xs text-slate-600">{r.status}</div>
                  <div className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                    {r.count}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmSheetsOpen}
        onCancel={() => setConfirmSheetsOpen(false)}
        onConfirm={handleExportSheets}
        title="Export Report to Google Sheets"
        description="Create a new Google Spreadsheet in your Google Drive containing the current Lead Conversion Summary?"
        confirmLabel="Create Google Sheet"
        loading={exportingSheets}
      />
    </div>
  );
}
