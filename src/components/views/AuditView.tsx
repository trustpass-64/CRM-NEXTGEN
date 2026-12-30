import React, { useMemo, useState } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import { AuditLogRecord, BrandFilter, UserProfile } from '../../types/crm';
import { formatDateTime } from '../../lib/validation';

interface AuditViewProps {
  profile: UserProfile;
  brandFilter: BrandFilter;
  auditLogs: AuditLogRecord[];
}

export function AuditView({ profile, brandFilter, auditLogs }: AuditViewProps) {
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('ALL');

  const entities = useMemo(() => {
    const set = new Set<string>();
    for (const log of auditLogs) set.add(log.entityType);
    return Array.from(set).sort();
  }, [auditLogs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((log) => {
      if (brandFilter !== 'ALL' && log.workspaceId !== brandFilter && log.workspaceId !== 'COMMON') {
        return false;
      }
      if (entityFilter !== 'ALL' && log.entityType !== entityFilter) return false;
      if (!q) return true;
      return (
        log.action.toLowerCase().includes(q) ||
        log.summary.toLowerCase().includes(q) ||
        (log.actorName ?? '').toLowerCase().includes(q) ||
        log.entityId.toLowerCase().includes(q)
      );
    });
  }, [auditLogs, brandFilter, entityFilter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Immutable Audit Log</h1>
          <p className="mt-0.5 text-sm text-slate-500">
            Append-only history of administrative, sales, document, and financial actions.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
          <ShieldCheck className="h-4 w-4" />
          Write-once enforcement active
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search actor, action, entity ID, or summary..."
            className="w-full rounded-md border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-blue-600 focus:bg-white focus:outline-none"
          />
        </div>
        <select
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
        >
          <option value="ALL">All Entities</option>
          {entities.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Workspace</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-sm text-slate-500">
                    No audit entries match your filter.
                  </td>
                </tr>
              ) : (
                filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">
                      {formatDateTime(log.createdAt, profile.timezone)}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">
                      {log.workspaceId}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-900">
                      {log.actorName || log.actorId}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-blue-700">{log.action}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {log.entityType}{' '}
                      <span className="font-mono text-[11px] text-slate-400">
                        {log.entityId.slice(0, 14)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{log.summary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
