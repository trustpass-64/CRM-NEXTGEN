import { z } from 'zod';
import {
  DOCUMENT_CATEGORIES,
  FOLLOW_UP_TYPES,
  LEAD_SOURCES,
  LEAD_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PROJECT_STATUSES,
  QUOTATION_STATUSES,
} from '../types/crm';

export const safeIdRegex = /^[a-zA-Z0-9_-]+$/;

export function generateSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 18);
  return `${prefix}_${rand}`;
}

export function toCents(amount: number | string): number {
  const parsed = typeof amount === 'string' ? Number(amount.replace(/[^0-9.-]/g, '')) : amount;
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

export function formatCurrency(cents: number | undefined, currency = 'INR'): string {
  const value = (cents ?? 0) / 100;
  return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value);
}

export function normalizePhone(mobile: string): string {
  return mobile.replace(/[^0-9]/g, '').slice(-10);
}

export function buildLeadDedupeKey(
  workspaceId: 'UPSKILLS' | 'NEXTGEN',
  mobile: string,
  email?: string,
): string {
  const normPhone = normalizePhone(mobile);
  const normEmail = (email ?? '').trim().toLowerCase();
  return `${workspaceId}_${normPhone}${normEmail ? `_${normEmail}` : ''}`.slice(0, 240);
}

export function formatDateTime(
  value: unknown,
  timezone?: string,
): string {
  if (!value) return '—';
  let date: Date | null = null;
  if (value instanceof Date) {
    date = value;
  } else if (typeof value === 'string') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) date = d;
  } else if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    date = (value as { toDate: () => Date }).toDate();
  }
  if (!date) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    }).format(date);
  } catch {
    return date.toLocaleString();
  }
}

export function formatDateOnly(value: string | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(d);
}

export function isSafeHttpUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function escapeCsvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Strict Zod schemas synchronized with firebase-blueprint.json
export const leadInputSchema = z.object({
  workspaceId: z.enum(['UPSKILLS', 'NEXTGEN']),
  fullName: z.string().trim().min(1, 'Full name is required').max(120),
  mobile: z.string().trim().min(5, 'Valid mobile number required').max(30),
  email: z.string().trim().email('Invalid email').max(200).optional().or(z.literal('')),
  city: z.string().trim().max(80).optional(),
  state: z.string().trim().max(80).optional(),
  organization: z.string().trim().max(160).optional(),
  source: z.enum(LEAD_SOURCES),
  campaign: z.string().trim().max(100).optional(),
  status: z.enum(LEAD_STATUSES),
  interest: z.string().trim().max(160).optional(),
  expectedValue: z.coerce.number().min(0).max(100000000),
  notes: z.string().trim().max(2000).optional(),
  nextFollowUpDate: z.string().trim().max(40).optional(),
  assignedTo: z.string().trim().max(128).optional(),
  assignedName: z.string().trim().max(120).optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export const followUpInputSchema = z.object({
  workspaceId: z.enum(['UPSKILLS', 'NEXTGEN']),
  entityType: z.enum(['LEAD', 'CONTACT']),
  entityId: z.string().regex(safeIdRegex).max(128),
  entityName: z.string().trim().min(1).max(160),
  type: z.enum(FOLLOW_UP_TYPES),
  dueAt: z.string().trim().min(1).max(40),
  notes: z.string().trim().max(1500).optional(),
  assignedTo: z.string().trim().max(128).optional(),
  assignedName: z.string().trim().max(120).optional(),
});

export const courseInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1500).optional(),
  duration: z.string().trim().min(1).max(60),
  fee: z.coerce.number().min(0).max(10000000),
});

export const partnerInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  contactName: z.string().trim().max(120).optional(),
  mobile: z.string().trim().max(30).optional(),
  email: z.string().trim().email().max(200).optional().or(z.literal('')),
  city: z.string().trim().max(80).optional(),
  address: z.string().trim().max(300).optional(),
  referralCode: z.string().trim().min(2).max(40),
  commissionPercent: z.coerce.number().min(0).max(100),
  agreementStatus: z.enum(['Pending', 'Active', 'Expired']),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

export const projectInputSchema = z.object({
  name: z.string().trim().min(1).max(160),
  clientName: z.string().trim().min(1).max(140),
  clientId: z.string().max(128).optional(),
  description: z.string().trim().max(2000).optional(),
  status: z.enum(PROJECT_STATUSES),
  budget: z.coerce.number().min(0).max(100000000),
  progressPercent: z.coerce.number().min(0).max(100),
  startDate: z.string().trim().max(40).optional(),
  deadline: z.string().trim().max(40).optional(),
  assignedTeam: z.array(z.string().trim().max(80)).max(15).optional(),
});

export const paymentInputSchema = z.object({
  workspaceId: z.enum(['UPSKILLS', 'NEXTGEN']),
  customerName: z.string().trim().min(1).max(140),
  customerId: z.string().max(128).optional(),
  relatedType: z.enum(['COURSE', 'PROJECT', 'OTHER']).optional(),
  relatedId: z.string().max(128).optional(),
  relatedTitle: z.string().trim().max(160).optional(),
  entryType: z.enum(['PAYMENT', 'REFUND', 'ADJUSTMENT']),
  amount: z.coerce.number().positive('Amount must be greater than zero').max(100000000),
  method: z.enum(PAYMENT_METHODS),
  status: z.enum(PAYMENT_STATUSES),
  paymentDate: z.string().trim().min(1).max(40),
  referenceNumber: z.string().trim().max(120).optional(),
  originalPaymentId: z.string().max(128).optional(),
  notes: z.string().trim().max(1000).optional(),
  idempotencyKey: z.string().regex(safeIdRegex).min(6).max(128),
});

export const quotationInputSchema = z.object({
  clientName: z.string().trim().min(1).max(140),
  clientId: z.string().max(128).optional(),
  items: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(200),
        qty: z.coerce.number().positive().max(10000),
        unitPrice: z.coerce.number().min(0).max(100000000),
      }),
    )
    .min(1)
    .max(30),
  discount: z.coerce.number().min(0).max(100000000),
  taxPercent: z.coerce.number().min(0).max(100),
  status: z.enum(QUOTATION_STATUSES),
  validUntil: z.string().trim().max(40).optional(),
  notes: z.string().trim().max(1500).optional(),
});

export const documentMetaSchema = z.object({
  workspaceId: z.enum(['UPSKILLS', 'NEXTGEN', 'COMMON']),
  folderId: z.string().max(128).optional(),
  name: z.string().trim().min(1).max(200),
  category: z.enum(DOCUMENT_CATEGORIES),
  description: z.string().trim().max(1000).optional(),
  tags: z.array(z.string().trim().max(40)).max(10).optional(),
});
