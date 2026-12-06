import {
  AppRole,
  ReportStatus,
  ChildReportStatus,
  ChildReportType,
} from '@portal/core/constants/app.constants';

export interface Attachment {
  id: string;
  filename: string;
  url: string;
  createdAt: string;
}

/**
 * One free-entry report statistic, typed by the inspector: a label, a value and
 * optionally the serials it concerns (referenced by serial text, which — unlike the
 * serial id — is stable across offline temp-id remaps).
 */
export interface ReportStatistic {
  id: string;
  label: string;
  value: string;
  serials: string[];
  /** Set on a manual statistic (typed, not computed): the report header key its value lives under. */
  manualField?: string;
}

export interface LocalInspectionReport {
  id: string;
  customerId: string | null;
  poNumber: string;
  reportNumber?: string | null;
  status: ReportStatus;
  templateKey: string;
  templateVersion: number;
  templateHash: string;
  // Phase B3: the template's structured definition, embedded in the
  // GET /inspection-reports payload (null for every report until cutover). Drives
  // the definition-driven inspection form; absent/null → legacy hardcoded schema.
  definitionJson?: unknown | null;
  // Derived server-side (detail payload only): the inspector's NAME — the user behind the
  // most recent action taken during IN_INSPECTION. Resolved by the API so every role sees
  // it (the local user cache is admin-only). Absent until the detail has been pulled.
  inspectorName?: string | null;
  version: number;
  // Phase D step 3 — the generic, definition-keyed header store (fieldKey -> value)
  // is the sole header-field carrier. The generic header edit writes header-scope
  // values here as one map; the effective header view reads them directly. The
  // legacy named columns were retired with their backend columns.
  headerData?: Record<string, unknown> | null;
  // Free-entry statistics (label + value + optional serials) — replaces the former
  // computed outcome KPIs. Written as a whole list through the report-update path.
  statistics?: ReportStatistic[] | null;
  attachments?: Attachment[];
  syncState?: 'PENDING' | 'SYNCED' | 'CONFLICT' | 'ERROR';
  updatedAt?: string;
  pendingTransitionToStatus?: ReportStatus | null;
  availableTransitions?: string | null;
}

export type SerialApprovalStatus =
  'NOT_INSPECTED' | 'INSPECTED_DRAFT' | 'SUBMITTED_FOR_APPROVAL' | 'APPROVED';

export interface LocalSerialNumber {
  id: string;
  inspectionReportId: string;
  value: string;
  version: number;
  inspectionJson?: Record<string, unknown>;
  approvalStatus?: SerialApprovalStatus;
  syncState?: 'PENDING' | 'SYNCED' | 'CONFLICT' | 'ERROR';
  updatedAt?: string;
}

export interface LocalInspectionApprovalBatch {
  id: string;
  tenantId: string;
  inspectionReportId: string;
  childReportId?: string | null;
  submittedByUserId: string;
  submittedAt: string;
  reviewedByUserId?: string | null;
  reviewedAt?: string | null;
  status: 'SUBMITTED' | 'APPROVED' | 'RETURNED';
  notes?: string | null;
  version: number;
  /** Names as the server sends them with the batch (a non-admin cannot read the user list). */
  submittedByName?: string | null;
  reviewedByName?: string | null;
  syncState?: 'PENDING' | 'SYNCED' | 'CONFLICT' | 'ERROR';
}

export interface LocalBatchSerialNumber {
  id: string;
  inspectionApprovalBatchId: string;
  serialNumberId: string;
  status?: 'PENDING' | 'APPROVED' | 'RETURNED';
}

export interface LocalUser {
  id: string;
  tenantId: string;
  email: string;
  name: string | null;
  role: AppRole;
  isActive: boolean;
  mustChangePassword: boolean;
  updatedAt: string;
  customerId?: string | null;
  syncState?: 'CLEAN' | 'PENDING_CREATE' | 'PENDING_UPDATE';
}

export interface LocalCustomer {
  id: string;
  name: string;
  code?: string | null;
  email?: string | null;
  phone?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  city?: string | null;
  country?: string | null;
  isActive: boolean;
  version: number;
  syncState?: 'PENDING' | 'SYNCED' | 'CONFLICT' | 'ERROR';
  updatedAt?: string;
  deactivatedAt?: string | null;
  deactivationReason?: string | null;
  /** Branding (online-only, admin): `#rrggbb` or null for the default palette. */
  brandColor?: string | null;
  /** Storage key of the customer's logo; null/absent when there is none. */
  logoKey?: string | null;
}

export type OutboxStatus = 'PENDING' | 'SYNCED' | 'FAILED' | 'CONFLICT';

export interface OutboxItem {
  id: string;
  idempotencyKey: string;
  createdAt: string;
  entityType: string;
  entityId: string;
  operation: string;
  payload: Record<string, unknown>;
  status: OutboxStatus;
  attemptCount: number;
  lastError: string | null;
}

export interface MetaRecord {
  key: string;
  value: unknown;
}

export interface LocalTransitionLog {
  id: string;
  inspectionReportId: string;
  fromStatus: ReportStatus;
  toStatus: ReportStatus;
  userId: string;
  timestamp: string;
  reason?: string | null;
  previousActiveStatus?: ReportStatus | null;
  /** Who did it, as the server names them (a non-admin cannot read the user list). */
  userName?: string | null;
}

export interface LocalChildReport {
  id: string;
  tenantId: string;
  inspectionReportId: string;
  serialNumbers: Array<{
    id: string;
    serial: string;
    inspectionData?: Record<string, unknown>;
    disposition?: string;
    approvalStatus?: SerialApprovalStatus;
  }>;
  reportNumber?: string | null;
  type: ChildReportType;
  status: ChildReportStatus;
  notes?: string | null;
  version: number;
  syncState?: 'PENDING' | 'SYNCED' | 'CONFLICT' | 'ERROR';
  updatedAt?: string;
}
