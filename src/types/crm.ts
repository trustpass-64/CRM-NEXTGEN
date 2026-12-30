export type WorkspaceId = 'UPSKILLS' | 'NEXTGEN' | 'COMMON';
export type BusinessWorkspaceId = 'UPSKILLS' | 'NEXTGEN';
export type BrandFilter = 'ALL' | BusinessWorkspaceId;

export type UserRole =
  | 'SUPER_ADMIN'
  | 'BRAND_ADMIN'
  | 'SALES_EXECUTIVE'
  | 'PROJECT_MANAGER'
  | 'EMPLOYEE';

export type UserStatus = 'ACTIVE' | 'INACTIVE' | 'PENDING';

export const LEAD_SOURCES = [
  'Website',
  'WhatsApp',
  'Facebook',
  'Instagram',
  'Google',
  'Referral',
  'Direct Contact',
  'Partner Institute',
  'Other',
] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STATUSES = [
  'New',
  'Contacted',
  'Interested',
  'Meeting Scheduled',
  'Proposal Sent',
  'Negotiation',
  'Converted',
  'Lost',
  'Not Interested',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const FOLLOW_UP_TYPES = ['Call', 'WhatsApp', 'Email', 'Meeting'] as const;
export type FollowUpType = (typeof FOLLOW_UP_TYPES)[number];

export const PROJECT_STATUSES = [
  'Requirement Gathering',
  'Planning',
  'Design',
  'Development',
  'Testing',
  'Client Review',
  'Deployment',
  'Completed',
  'On Hold',
  'Cancelled',
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const QUOTATION_STATUSES = [
  'Draft',
  'Sent',
  'Viewed',
  'Accepted',
  'Rejected',
  'Expired',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const PAYMENT_METHODS = [
  'UPI',
  'Bank Transfer',
  'Card',
  'Cash',
  'Cheque',
  'Gateway',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = [
  'Pending',
  'Successful',
  'Failed',
  'Refunded',
  'Partially Refunded',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const DOCUMENT_CATEGORIES = [
  'Agreements',
  'MOU',
  'Invoices',
  'Receipts',
  'Certificates',
  'Business Documents',
  'Legal Documents',
  'Project Files',
  'Student Documents',
  'Personal & Common Documents',
  'Other Documents',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export interface TimestampLike {
  toDate: () => Date;
  seconds: number;
  nanoseconds: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  workspaces: WorkspaceId[];
  designation?: string;
  department?: string;
  phone?: string;
  status: UserStatus;
  joiningDate?: string;
  timezone?: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface LeadRecord {
  id: string;
  workspaceId: BusinessWorkspaceId;
  fullName: string;
  mobile: string;
  email?: string;
  city?: string;
  state?: string;
  organization?: string;
  source: LeadSource;
  campaign?: string;
  status: LeadStatus;
  interest?: string;
  expectedValueCents: number;
  notes?: string;
  nextFollowUpDate?: string;
  assignedTo?: string;
  assignedName?: string;
  dedupeKey?: string;
  convertedContactId?: string;
  lat?: number;
  lng?: number;
  version: number;
  archived: boolean;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface LeadActivityRecord {
  id: string;
  leadId: string;
  workspaceId: BusinessWorkspaceId;
  type: 'CREATED' | 'STATUS_CHANGE' | 'NOTE' | 'FOLLOW_UP' | 'CONVERTED' | 'ASSIGNED' | 'EDITED' | 'ARCHIVED';
  summary: string;
  fromStatus?: string;
  toStatus?: string;
  ownerId: string;
  actorName?: string;
  createdAt?: TimestampLike | Date;
}

export interface FollowUpRecord {
  id: string;
  workspaceId: BusinessWorkspaceId;
  entityType: 'LEAD' | 'CONTACT';
  entityId: string;
  entityName: string;
  type: FollowUpType;
  dueAt: string;
  nextFollowUpAt?: string;
  notes?: string;
  status: 'Pending' | 'Completed' | 'Rescheduled';
  assignedTo?: string;
  assignedName?: string;
  meetLink?: string;
  calendarEventId?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface ContactRecord {
  id: string;
  workspaceId: BusinessWorkspaceId;
  fullName: string;
  mobile: string;
  email?: string;
  organization?: string;
  city?: string;
  state?: string;
  type: 'Customer' | 'Client' | 'Student';
  sourceLeadId?: string;
  notes?: string;
  lat?: number;
  lng?: number;
  archived: boolean;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface CourseRecord {
  id: string;
  workspaceId: 'UPSKILLS';
  title: string;
  description?: string;
  duration: string;
  feeCents: number;
  status: 'Active' | 'Archived';
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface BatchRecord {
  id: string;
  workspaceId: 'UPSKILLS';
  name: string;
  courseId: string;
  courseTitle?: string;
  instructorName?: string;
  startDate?: string;
  endDate?: string;
  status: 'Upcoming' | 'Ongoing' | 'Completed';
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface StudentRecord {
  id: string;
  workspaceId: 'UPSKILLS';
  contactId?: string;
  fullName: string;
  mobile: string;
  email?: string;
  courseId: string;
  courseTitle?: string;
  batchId?: string;
  batchName?: string;
  instructorName?: string;
  partnerId?: string;
  referralCode?: string;
  admissionDate?: string;
  admissionStatus: 'Enrolled' | 'In Progress' | 'Completed' | 'Dropped';
  feeCents: number;
  paidCents: number;
  certificateStatus: 'Not Eligible' | 'Pending' | 'Issued';
  certificateRef?: string;
  certificateIssuedAt?: string;
  certificateDocUrl?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface PartnerRecord {
  id: string;
  workspaceId: 'UPSKILLS';
  name: string;
  contactName?: string;
  mobile?: string;
  email?: string;
  city?: string;
  address?: string;
  referralCode: string;
  commissionPercent: number;
  agreementStatus: 'Pending' | 'Active' | 'Expired';
  lat?: number;
  lng?: number;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface CommissionRecord {
  id: string;
  workspaceId: 'UPSKILLS';
  partnerId: string;
  partnerName?: string;
  studentId: string;
  studentName?: string;
  sourcePaymentId: string;
  amountCents: number;
  ratePercent?: number;
  status: 'Payable' | 'Paid';
  payoutRef?: string;
  paidAt?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface QuotationItem {
  description: string;
  qty: number;
  unitPriceCents: number;
}

export interface QuotationRecord {
  id: string;
  workspaceId: 'NEXTGEN';
  quoteNumber: string;
  clientName: string;
  clientId?: string;
  items: QuotationItem[];
  subtotalCents?: number;
  discountCents?: number;
  taxCents?: number;
  totalCents: number;
  status: QuotationStatus;
  validUntil?: string;
  docUrl?: string;
  notes?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface AgreementRecord {
  id: string;
  workspaceId: 'NEXTGEN';
  title: string;
  clientName: string;
  clientId?: string;
  projectId?: string;
  startDate?: string;
  expiryDate?: string;
  status: 'Draft' | 'Sent' | 'Signed' | 'Expired';
  docUrl?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface ProjectRecord {
  id: string;
  workspaceId: 'NEXTGEN';
  name: string;
  clientId?: string;
  clientName: string;
  description?: string;
  status: ProjectStatus;
  budgetCents: number;
  paidCents: number;
  paymentStatus?: 'Unpaid' | 'Partial' | 'Paid';
  progressPercent: number;
  startDate?: string;
  deadline?: string;
  assignedTeam?: string[];
  version: number;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface TaskRecord {
  id: string;
  workspaceId: BusinessWorkspaceId;
  projectId: string;
  projectName?: string;
  title: string;
  description?: string;
  priority: 'Low' | 'Medium' | 'High' | 'Urgent';
  status: 'Todo' | 'In Progress' | 'Review' | 'Done';
  assigneeId?: string;
  assigneeName?: string;
  deadline?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface PaymentRecord {
  id: string;
  workspaceId: BusinessWorkspaceId;
  idempotencyKey: string;
  invoiceNumber: string;
  customerName: string;
  customerId?: string;
  relatedType?: 'COURSE' | 'PROJECT' | 'OTHER';
  relatedId?: string;
  relatedTitle?: string;
  entryType: 'PAYMENT' | 'REFUND' | 'ADJUSTMENT';
  amountCents: number;
  method: PaymentMethod;
  status: PaymentStatus;
  paymentDate: string;
  referenceNumber?: string;
  originalPaymentId?: string;
  notes?: string;
  recordedByName?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
}

export interface FolderRecord {
  id: string;
  workspaceId: WorkspaceId;
  name: string;
  parentId?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface VaultDocumentRecord {
  id: string;
  workspaceId: WorkspaceId;
  folderId?: string;
  name: string;
  category: DocumentCategory;
  description?: string;
  tags?: string[];
  mimeType?: string;
  sizeBytes?: number;
  driveFileId?: string;
  webViewLink?: string;
  version: number;
  archived: boolean;
  uploadedByName?: string;
  ownerId: string;
  createdAt?: TimestampLike | Date;
  updatedAt?: TimestampLike | Date;
}

export interface NotificationRecord {
  id: string;
  workspaceId: WorkspaceId;
  userId: string;
  type: string;
  title: string;
  message: string;
  read: boolean;
  dedupeKey?: string;
  createdAt?: TimestampLike | Date;
}

export interface AuditLogRecord {
  id: string;
  workspaceId: WorkspaceId;
  actorId: string;
  actorName?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  createdAt?: TimestampLike | Date;
}

export type AppRoute =
  | 'dashboard'
  | 'leads'
  | 'followups'
  | 'contacts'
  | 'upskills'
  | 'nextgen'
  | 'payments'
  | 'vault'
  | 'team'
  | 'reports'
  | 'workspace'
  | 'map'
  | 'spatial3d'
  | 'audit';
