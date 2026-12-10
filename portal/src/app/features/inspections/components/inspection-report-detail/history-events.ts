/**
 * The Activity tab's entries: the report's status changes plus the approval batch events
 * that happen between them (a batch submitted, then approved or returned). Status changes
 * alone hide who actually did the work: an inspector submitting serials never moves the
 * report's status. Built from what is stored on the device, so it reads the same online
 * and offline.
 */
export interface HistoryEntry {
  id: string;
  timestamp: string;
  userName?: string | null;
  fromStatus?: string;
  toStatus?: string;
  reason?: string | null;
  /** Set on a batch event: shown as one badge instead of from/to statuses. */
  label?: string;
}

interface BatchLike {
  batch: {
    id: string;
    status: string;
    submittedAt: string;
    reviewedAt?: string | null;
    notes?: string | null;
  };
  serials: unknown[];
  submittedByName?: string;
  reviewedByName?: string;
}

const known = (name?: string) => (name && name !== 'Unknown' ? name : '');

export function mergeBatchEvents(
  logs: HistoryEntry[],
  batches: BatchLike[],
): HistoryEntry[] {
  const events: HistoryEntry[] = [];
  for (const b of batches) {
    const n = b.serials.length;
    const pipes = `${n} ${n === 1 ? 'pipe' : 'pipes'}`;
    events.push({
      id: `batch-submit-${b.batch.id}`,
      timestamp: b.batch.submittedAt,
      userName: known(b.submittedByName),
      label: `Batch submitted, ${pipes}`,
    });
    if (b.batch.reviewedAt && b.batch.status !== 'SUBMITTED') {
      events.push({
        id: `batch-review-${b.batch.id}`,
        timestamp: b.batch.reviewedAt,
        userName: known(b.reviewedByName),
        label:
          b.batch.status === 'APPROVED' ? 'Batch approved' : 'Batch returned',
        reason: b.batch.status === 'RETURNED' ? b.batch.notes : null,
      });
    }
  }
  return [...logs, ...events].sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}
