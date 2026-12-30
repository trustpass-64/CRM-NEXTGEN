import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AppRoute,
  BrandFilter,
  ContactRecord,
  FollowUpRecord,
  LEAD_SOURCES,
  LeadRecord,
  PaymentRecord,
  ProjectRecord,
  StudentRecord,
} from '../../types/crm';
import { formatCurrency, formatDateTime } from '../../lib/validation';

interface DashboardViewProps {
  brandFilter: BrandFilter;
  leads: LeadRecord[];
  contacts: ContactRecord[];
  followUps: FollowUpRecord[];
  payments: PaymentRecord[];
  projects: ProjectRecord[];
  students: StudentRecord[];
  onNavigate: (route: AppRoute) => void;
}

export function DashboardView({
  brandFilter,
  leads,
  contacts,
  followUps,
  payments,
  projects,
  students,
  onNavigate,
}: DashboardViewProps) {
  const matchBrand = (ws: 'UPSKILLS' | 'NEXTGEN') => brandFilter === 'ALL' || brandFilter === ws;

  const stats = useMemo(() => {
    const fLeads = leads.filter((l) => !l.archived && matchBrand(l.workspaceId));
    const fContacts = contacts.filter((c) => !c.archived && matchBrand(c.workspaceId));
    const fPayments = payments.filter((p) => matchBrand(p.workspaceId));
    const fProjects = projects.filter(() => matchBrand('NEXTGEN'));
    const fFollowUps = followUps.filter((f) => matchBrand(f.workspaceId));
    const fStudents = students.filter(() => matchBrand('UPSKILLS'));

    const grossRevenueCents = fPayments
      .filter((p) => p.entryType === 'PAYMENT' && p.status === 'Successful')
      .reduce((sum, p) => sum + p.amountCents, 0);

    const refundsCents = fPayments
      .filter((p) => p.entryType === 'REFUND' && p.status === 'Successful')
      .reduce((sum, p) => sum + p.amountCents, 0);

    const pendingPaymentEntries = fPayments
      .filter((p) => p.status === 'Pending')
      .reduce((sum, p) => sum + p.amountCents, 0);

    const projectBalanceCents = fProjects.reduce(
      (sum, pr) => sum + Math.max(0, pr.budgetCents - pr.paidCents),
      0,
    );
    const studentBalanceCents = fStudents.reduce(
      (sum, st) => sum + Math.max(0, st.feeCents - st.paidCents),
      0,
    );

    const convertedLeads = fLeads.filter((l) => l.status === 'Converted').length;
    const newLeads = fLeads.filter((l) => l.status === 'New').length;
    const activeProjects = fProjects.filter(
      (p) => !['Completed', 'Cancelled'].includes(p.status),
    ).length;
    const completedProjects = fProjects.filter((p) => p.status === 'Completed').length;

    const now = Date.now();
    const upcomingFollowUps = fFollowUps.filter(
      (f) => f.status !== 'Completed' && new Date(f.dueAt).getTime() >= now - 86400000,
    );
    const overdueFollowUps = fFollowUps.filter(
      (f) => f.status !== 'Completed' && new Date(f.dueAt).getTime() < now - 86400000,
    );

    // Revenue by brand
    const upskillsRev = payments
      .filter(
        (p) =>
          p.workspaceId === 'UPSKILLS' &&
          p.entryType === 'PAYMENT' &&
          p.status === 'Successful',
      )
      .reduce((s, p) => s + p.amountCents, 0);
    const nextgenRev = payments
      .filter(
        (p) =>
          p.workspaceId === 'NEXTGEN' &&
          p.entryType === 'PAYMENT' &&
          p.status === 'Successful',
      )
      .reduce((s, p) => s + p.amountCents, 0);

    // Lead sources
    const sourceData = LEAD_SOURCES.map((src) => {
      const subset = fLeads.filter((l) => l.source === src);
      return {
        source: src,
        leads: subset.length,
        converted: subset.filter((l) => l.status === 'Converted').length,
      };
    }).filter((d) => d.leads > 0);

    // Employee performance derived directly from live records
    const empMap: Record<
      string,
      { name: string; assigned: number; converted: number; followUpsDone: number }
    > = {};
    for (const l of fLeads) {
      const key = l.assignedName || 'Unassigned';
      if (!empMap[key]) empMap[key] = { name: key, assigned: 0, converted: 0, followUpsDone: 0 };
      empMap[key].assigned += 1;
      if (l.status === 'Converted') empMap[key].converted += 1;
    }
    for (const f of fFollowUps) {
      if (f.status !== 'Completed') continue;
      const key = f.assignedName || 'Unassigned';
      if (!empMap[key]) empMap[key] = { name: key, assigned: 0, converted: 0, followUpsDone: 0 };
      empMap[key].followUpsDone += 1;
    }

    return {
      totalLeads: fLeads.length,
      newLeads,
      convertedLeads,
      activeClients: fContacts.length,
      netRevenueCents: Math.max(0, grossRevenueCents - refundsCents),
      refundsCents,
      pendingCents: pendingPaymentEntries + projectBalanceCents + studentBalanceCents,
      activeProjects,
      completedProjects,
      upcomingFollowUps,
      overdueCount: overdueFollowUps.length,
      revenueByBrand: [
        { brand: 'UpSkills', revenue: Math.round(upskillsRev / 100) },
        { brand: 'NextGen', revenue: Math.round(nextgenRev / 100) },
      ],
      sourceData,
      employees: Object.values(empMap).sort((a, b) => b.converted - a.converted || b.assigned - a.assigned),
    };
  }, [brandFilter, leads, contacts, followUps, payments, projects, students]);

  const kpis = [
    { label: 'Total leads', value: String(stats.totalLeads), sub: `${stats.newLeads} new · ${stats.convertedLeads} converted` },
    { label: 'Active clients', value: String(stats.activeClients), sub: 'Contacts & students' },
    { label: 'Net revenue', value: formatCurrency(stats.netRevenueCents), sub: `Refunds: ${formatCurrency(stats.refundsCents)}` },
    { label: 'Outstanding balance', value: formatCurrency(stats.pendingCents), sub: 'Excludes pending from revenue' },
    { label: 'Follow-ups due', value: String(stats.upcomingFollowUps.length), sub: `${stats.overdueCount} overdue` },
    { label: 'Projects', value: `${stats.activeProjects} active`, sub: `${stats.completedProjects} completed` },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Executive Overview
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            Live metrics aggregated from {brandFilter === 'ALL' ? 'UpSkills and NextGen' : brandFilter} records
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('leads')}
            className="rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 whitespace-nowrap"
          >
            Manage leads
          </button>
          <button
            type="button"
            onClick={() => onNavigate('payments')}
            className="rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            Record payment
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 border border-slate-200 bg-white rounded-lg overflow-hidden divide-y sm:divide-y-0 sm:grid-flow-row">
        {kpis.map((item, idx) => (
          <div
            key={item.label}
            className={`p-5 ${
              idx % 3 !== 0 ? 'xl:border-l border-slate-200' : ''
            } ${idx >= 3 ? 'xl:border-t border-slate-200' : ''} ${
              idx % 2 === 1 ? 'sm:max-xl:border-l sm:max-xl:border-slate-200' : ''
            } ${idx >= 2 ? 'sm:max-xl:border-t sm:max-xl:border-slate-200' : ''}`}
          >
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
              {item.value}
            </p>
            <p className="mt-1 text-xs text-slate-500">{item.sub}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-5 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Collected revenue by brand</h2>
          <p className="text-xs text-slate-500 mt-0.5">Successful payments only (INR)</p>
          <div className="mt-4 h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.revenueByBrand}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="brand" tick={{ fontSize: 12, fill: '#475569' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  formatter={(v: unknown) => `₹${Number(v).toLocaleString('en-IN')}`}
                />
                <Bar dataKey="revenue" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-7 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Lead sources & conversions</h2>
          <p className="text-xs text-slate-500 mt-0.5">Total leads vs converted by acquisition channel</p>
          <div className="mt-4 h-56">
            {stats.sourceData.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center text-xs text-slate-500">
                <p>No leads recorded yet.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('leads')}
                  className="mt-2 font-medium text-blue-700 hover:underline"
                >
                  Add your first lead
                </button>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.sourceData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="source" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                  <Tooltip />
                  <Bar dataKey="leads" name="Total" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="converted" name="Converted" fill="#16a34a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-6 rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Upcoming follow-ups</h2>
            <button
              type="button"
              onClick={() => onNavigate('followups')}
              className="text-xs font-medium text-blue-700 hover:underline"
            >
              View all
            </button>
          </div>
          {stats.upcomingFollowUps.length === 0 ? (
            <p className="p-5 text-xs text-slate-500">No upcoming follow-ups scheduled.</p>
          ) : (
            <ul className="divide-y divide-slate-200">
              {stats.upcomingFollowUps.slice(0, 5).map((fu) => (
                <li key={fu.id} className="px-5 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-900 truncate">{fu.entityName}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {fu.type} · {fu.workspaceId} · {fu.notes || 'No notes'}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-600 tabular-nums shrink-0">
                    {formatDateTime(fu.dueAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="lg:col-span-6 rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-slate-900">Employee activity</h2>
          </div>
          {stats.employees.length === 0 ? (
            <p className="p-5 text-xs text-slate-500">
              Activity will appear once leads and follow-ups are assigned.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="px-5 py-2.5 font-medium">Employee</th>
                    <th className="px-3 py-2.5 font-medium text-right">Assigned</th>
                    <th className="px-3 py-2.5 font-medium text-right">Converted</th>
                    <th className="px-5 py-2.5 font-medium text-right">Follow-ups</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stats.employees.slice(0, 6).map((emp) => (
                    <tr key={emp.name} className="hover:bg-slate-50">
                      <td className="px-5 py-2.5 font-medium text-slate-900">{emp.name}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">{emp.assigned}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700">{emp.converted}</td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-slate-700">{emp.followUpsDone}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
