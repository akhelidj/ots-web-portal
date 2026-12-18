/**
 * What happens to a queued change after one try. The only place that decides it.
 *
 *   PENDING -> SYNCED    the server took it
 *   PENDING -> PENDING   the server could not be reached, or the dispatcher did nothing: retry
 *   PENDING -> FAILED    the server refused it (4xx other than 409): the user must act
 *   PENDING -> CONFLICT  the record changed on the server (409), or it waits on one that did
 *   CONFLICT -> PENDING  the user resolved it (see the conflict resolution service)
 */
import { OutboxStatus } from '@portal/core/offline/models/types';

export interface TryOutcome {
  status: OutboxStatus;
  lastError: string | null;
  /** A refused or conflicting change holds every later change to the same record. */
  holdsRecord: boolean;
}

/** Why an item is held behind another record's conflict. */
export const DEPENDENCY_MARKER = 'Dependency is in CONFLICT';

export const NOT_DISPATCHED =
  'Dispatcher returned false without throwing conflict.';

/** The change waits on a record that is in conflict. */
export function heldBehindConflict(): TryOutcome {
  return {
    status: 'CONFLICT',
    lastError: DEPENDENCY_MARKER,
    holdsRecord: false,
  };
}

/** The dispatcher answered without throwing: true when the server took the change. */
export function afterDispatch(succeeded: boolean): TryOutcome {
  return succeeded
    ? { status: 'SYNCED', lastError: null, holdsRecord: false }
    : { status: 'PENDING', lastError: NOT_DISPATCHED, holdsRecord: false };
}

/** The dispatcher threw. */
export function afterFailure(e: unknown): TryOutcome {
  const err = e as { name?: string; status?: number; message?: string };
  if (err?.name === 'ConflictError' || err?.status === 409) {
    return {
      status: 'CONFLICT',
      lastError: err?.message || 'Conflict detected during sync.',
      holdsRecord: true,
    };
  }
  const refused = !!err?.status && err.status >= 400 && err.status < 500;
  return {
    status: refused ? 'FAILED' : 'PENDING',
    lastError: err?.message || 'Unknown error during dispatch.',
    holdsRecord: true,
  };
}
