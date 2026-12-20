import {
  InspectionReportStatus,
  ChildReportStatus,
  UserRole,
} from '@prisma/client';

// ----------------------------------------------------------------------
// 1. Authoritative InspectionReport Matrix
// ----------------------------------------------------------------------
// SUPERVISOR shares ADMIN's matrix on a report (intake, force-close and reopen included).
const ADMIN_INSPECTION_TRANSITIONS: Partial<
  Record<InspectionReportStatus, InspectionReportStatus[]>
> = {
  [InspectionReportStatus.DRAFT]: [
    InspectionReportStatus.RECEIVED,
    InspectionReportStatus.ON_HOLD,
    InspectionReportStatus.CLOSED,
  ],
  [InspectionReportStatus.RECEIVED]: [
    InspectionReportStatus.READY_FOR_CLEANING,
    InspectionReportStatus.ON_HOLD,
    InspectionReportStatus.CLOSED,
  ],
  [InspectionReportStatus.READY_FOR_CLEANING]: [
    InspectionReportStatus.READY_FOR_INSPECTION,
    InspectionReportStatus.ON_HOLD,
    InspectionReportStatus.CLOSED,
  ],
  [InspectionReportStatus.READY_FOR_INSPECTION]: [
    InspectionReportStatus.IN_INSPECTION,
    InspectionReportStatus.ON_HOLD,
    InspectionReportStatus.CLOSED,
  ],
  [InspectionReportStatus.IN_INSPECTION]: [
    InspectionReportStatus.PENDING_APPROVAL,
    InspectionReportStatus.ON_HOLD,
    InspectionReportStatus.CLOSED,
  ],
  [InspectionReportStatus.PENDING_APPROVAL]: [
    InspectionReportStatus.IN_INSPECTION,
    InspectionReportStatus.APPROVED,
    InspectionReportStatus.ON_HOLD,
    InspectionReportStatus.CLOSED,
  ],
  [InspectionReportStatus.APPROVED]: [
    InspectionReportStatus.ON_HOLD,
    InspectionReportStatus.CLOSED,
    InspectionReportStatus.IN_INSPECTION,
  ],
  [InspectionReportStatus.ON_HOLD]: [InspectionReportStatus.CLOSED], // Logic for "Previous Active State" handled in service
  [InspectionReportStatus.CLOSED]: [
    InspectionReportStatus.APPROVED,
    InspectionReportStatus.IN_INSPECTION,
  ],
};

export const INSPECTION_REPORT_TRANSITIONS: Record<
  UserRole,
  Partial<Record<InspectionReportStatus, InspectionReportStatus[]>>
> = {
  [UserRole.ADMIN]: ADMIN_INSPECTION_TRANSITIONS,
  [UserRole.RECEIVER]: {
    [InspectionReportStatus.DRAFT]: [InspectionReportStatus.RECEIVED],
    [InspectionReportStatus.RECEIVED]: [
      InspectionReportStatus.READY_FOR_CLEANING,
    ],
    [InspectionReportStatus.READY_FOR_CLEANING]: [
      InspectionReportStatus.READY_FOR_INSPECTION,
    ],
  },
  [UserRole.SUPERVISOR]: ADMIN_INSPECTION_TRANSITIONS,
  [UserRole.INSPECTOR]: {
    [InspectionReportStatus.READY_FOR_INSPECTION]: [
      InspectionReportStatus.IN_INSPECTION,
    ],
    [InspectionReportStatus.IN_INSPECTION]: [
      InspectionReportStatus.PENDING_APPROVAL,
      InspectionReportStatus.ON_HOLD,
    ],
  },
  [UserRole.CUSTOMER]: {},
};

// ----------------------------------------------------------------------
// 2. Authoritative ChildReport Matrix
// ----------------------------------------------------------------------
// SUPERVISOR shares ADMIN's matrix on a child report too.
const ADMIN_CHILD_TRANSITIONS: Partial<
  Record<ChildReportStatus, ChildReportStatus[]>
> = {
  [ChildReportStatus.DRAFT]: [ChildReportStatus.IN_INSPECTION],
  [ChildReportStatus.IN_INSPECTION]: [ChildReportStatus.PENDING_APPROVAL],
  [ChildReportStatus.PENDING_APPROVAL]: [ChildReportStatus.APPROVED],
  [ChildReportStatus.APPROVED]: [
    ChildReportStatus.CLOSED,
    ChildReportStatus.IN_INSPECTION,
  ],
};

export const CHILD_REPORT_TRANSITIONS: Record<
  UserRole,
  Partial<Record<ChildReportStatus, ChildReportStatus[]>>
> = {
  [UserRole.ADMIN]: ADMIN_CHILD_TRANSITIONS,
  [UserRole.SUPERVISOR]: ADMIN_CHILD_TRANSITIONS,
  [UserRole.INSPECTOR]: {
    [ChildReportStatus.DRAFT]: [ChildReportStatus.IN_INSPECTION],
    [ChildReportStatus.IN_INSPECTION]: [ChildReportStatus.PENDING_APPROVAL],
  },
  [UserRole.RECEIVER]: {},
  [UserRole.CUSTOMER]: {},
};

// ----------------------------------------------------------------------
// 3. Reason Requirements
// ----------------------------------------------------------------------
export function isReasonRequiredForInspection(
  fromStatus: InspectionReportStatus,
  toStatus: InspectionReportStatus,
): boolean {
  if (toStatus === InspectionReportStatus.ON_HOLD) return true;
  if (
    fromStatus === InspectionReportStatus.APPROVED &&
    toStatus === InspectionReportStatus.IN_INSPECTION
  )
    return true;
  if (fromStatus === InspectionReportStatus.CLOSED) return true;
  return false;
}

export function isReasonRequiredForChild(
  fromStatus: ChildReportStatus,
  toStatus: ChildReportStatus,
): boolean {
  if (
    fromStatus === ChildReportStatus.APPROVED &&
    toStatus === ChildReportStatus.IN_INSPECTION
  )
    return true;
  // ON_HOLD not in Child enum currently, but if added later:
  // if (toStatus === ChildReportStatus.ON_HOLD) return true;
  return false;
}

// ----------------------------------------------------------------------
// 4. Rules the rest of the API asks about
// ----------------------------------------------------------------------

/** Approved or closed: the report can no longer be edited, and it can be exported. */
export function isReportFinished(status: InspectionReportStatus): boolean {
  return (
    status === InspectionReportStatus.APPROVED ||
    status === InspectionReportStatus.CLOSED
  );
}

/** A new report starts as a draft. */
export const REPORT_INITIAL: InspectionReportStatus =
  InspectionReportStatus.DRAFT;

/** An approval batch is reviewed only while the report is being inspected or waits for approval. */
export function canReviewBatches(status: InspectionReportStatus): boolean {
  return (
    status === InspectionReportStatus.IN_INSPECTION ||
    status === InspectionReportStatus.PENDING_APPROVAL
  );
}

/** The status approving the last batch gives the report. */
export const REPORT_APPROVED_BY_BATCHES: InspectionReportStatus =
  InspectionReportStatus.APPROVED;

/**
 * The moves approval batches make on a rework report by themselves:
 * - ALL_SUBMITTED: every pipe was sent for approval
 * - ALL_APPROVED: every pipe is approved (from any status, as the code has always done)
 * - SOME_RETURNED: a pipe was sent back, so the rework report is open again
 */
export type ChildBatchEvent =
  'ALL_SUBMITTED' | 'ALL_APPROVED' | 'SOME_RETURNED';

export const CHILD_BATCH_MOVES: Record<
  ChildReportStatus,
  Partial<Record<ChildBatchEvent, ChildReportStatus>>
> = {
  [ChildReportStatus.DRAFT]: { ALL_APPROVED: ChildReportStatus.APPROVED },
  [ChildReportStatus.IN_INSPECTION]: {
    ALL_SUBMITTED: ChildReportStatus.PENDING_APPROVAL,
    ALL_APPROVED: ChildReportStatus.APPROVED,
  },
  [ChildReportStatus.PENDING_APPROVAL]: {
    ALL_APPROVED: ChildReportStatus.APPROVED,
    SOME_RETURNED: ChildReportStatus.IN_INSPECTION,
  },
  [ChildReportStatus.APPROVED]: {},
  [ChildReportStatus.CLOSED]: { ALL_APPROVED: ChildReportStatus.APPROVED },
};

/** Where a rework report goes when a batch event happens, or null when it stays. */
export function childStatusAfterBatch(
  from: ChildReportStatus,
  event: ChildBatchEvent,
): ChildReportStatus | null {
  return CHILD_BATCH_MOVES[from][event] ?? null;
}

/** A rework report is inspected only while it is in inspection. */
export function isChildInspectable(status: ChildReportStatus): boolean {
  return status === ChildReportStatus.IN_INSPECTION;
}

/** A rework report starts as a draft. */
export const CHILD_INITIAL: ChildReportStatus = ChildReportStatus.DRAFT;

/** Approved or closed rework report. */
export function isChildFinished(status: ChildReportStatus): boolean {
  return (
    status === ChildReportStatus.APPROVED || status === ChildReportStatus.CLOSED
  );
}

/** Pipes can be removed from a report only before its inspection starts. */
export function canRemovePipes(status: InspectionReportStatus): boolean {
  return (
    status === InspectionReportStatus.DRAFT ||
    status === InspectionReportStatus.RECEIVED ||
    status === InspectionReportStatus.READY_FOR_CLEANING
  );
}
