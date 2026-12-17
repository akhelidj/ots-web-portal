import { InspectionApprovalBatchStatus } from '@prisma/client';

/**
 * The life of an approval batch. A batch stays SUBMITTED while any of its pipes still
 * waits for a decision, and is closed by the last decision made.
 *
 * - FINISH_APPROVING: the last waiting pipe was approved
 * - FINISH_RETURNING: the last waiting pipe was returned (a batch with any return ends
 *   as RETURNED, even if some of its pipes were approved before)
 */
export type BatchEvent = 'FINISH_APPROVING' | 'FINISH_RETURNING';

export const APPROVAL_BATCH: Record<
  InspectionApprovalBatchStatus,
  Partial<Record<BatchEvent, InspectionApprovalBatchStatus>>
> = {
  SUBMITTED: { FINISH_APPROVING: 'APPROVED', FINISH_RETURNING: 'RETURNED' },
  APPROVED: {},
  RETURNED: {},
};

export function nextBatchStatus(
  from: InspectionApprovalBatchStatus,
  event: BatchEvent,
): InspectionApprovalBatchStatus | null {
  return APPROVAL_BATCH[from][event] ?? null;
}

/** A batch can be reviewed only while it is SUBMITTED. */
export function isBatchOpen(status: InspectionApprovalBatchStatus): boolean {
  return Object.keys(APPROVAL_BATCH[status]).length > 0;
}

/** The state a batch is created in, and the only one in which it can be reviewed. */
export const BATCH_INITIAL: InspectionApprovalBatchStatus = 'SUBMITTED';
