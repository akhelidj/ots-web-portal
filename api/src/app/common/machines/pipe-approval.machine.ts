import { SerialApprovalStatus } from '@prisma/client';

/**
 * The life of a pipe's approval. This table is the only place that says which move is
 * allowed from which state; every write of `approvalStatus` asks it.
 *
 * - SAVE:    the inspector saves results (the first save marks the pipe inspected)
 * - SUBMIT:  the pipe is sent for approval in a batch
 * - APPROVE: the supervisor approves it
 * - RETURN:  the supervisor sends it back to be corrected
 * - REOPEN:  its report is reopened, so an approved pipe is inspectable again
 */
export type PipeEvent = 'SAVE' | 'SUBMIT' | 'APPROVE' | 'RETURN' | 'REOPEN';

type Moves = Partial<Record<PipeEvent, SerialApprovalStatus>>;

export const PIPE_APPROVAL: Record<SerialApprovalStatus, Moves> = {
  NOT_INSPECTED: { SAVE: 'INSPECTED_DRAFT' },
  INSPECTED_DRAFT: {
    SAVE: 'INSPECTED_DRAFT',
    SUBMIT: 'SUBMITTED_FOR_APPROVAL',
  },
  SUBMITTED_FOR_APPROVAL: { APPROVE: 'APPROVED', RETURN: 'INSPECTED_DRAFT' },
  APPROVED: { REOPEN: 'INSPECTED_DRAFT' },
};

const STATES = Object.keys(PIPE_APPROVAL) as SerialApprovalStatus[];

/** Where a pipe goes on `event`, or null when the event is not allowed there. */
export function nextPipeStatus(
  from: SerialApprovalStatus,
  event: PipeEvent,
): SerialApprovalStatus | null {
  return PIPE_APPROVAL[from][event] ?? null;
}

/** The states from which `event` is allowed: the filter for a bulk update. */
export function pipeStatesAllowing(event: PipeEvent): SerialApprovalStatus[] {
  return STATES.filter((s) => PIPE_APPROVAL[s][event] !== undefined);
}

/**
 * The state `event` always leads to, for a bulk update. Throws if the table gives
 * different targets, which would make a bulk write ambiguous.
 */
export function pipeStatusAfter(event: PipeEvent): SerialApprovalStatus {
  const targets = new Set(
    pipeStatesAllowing(event).map((s) => PIPE_APPROVAL[s][event]),
  );
  if (targets.size !== 1) {
    throw new Error(`Pipe event ${event} does not lead to one state`);
  }
  return [...targets][0] as SerialApprovalStatus;
}

/** A pipe can be edited only in the states where saving is allowed. */
export function isPipeEditable(status: SerialApprovalStatus): boolean {
  return PIPE_APPROVAL[status].SAVE !== undefined;
}

/** Whether `event` is allowed from `status`. */
export function pipeCan(status: SerialApprovalStatus, event: PipeEvent) {
  return PIPE_APPROVAL[status][event] !== undefined;
}

/** The state a new pipe starts in. */
export const PIPE_INITIAL: SerialApprovalStatus = 'NOT_INSPECTED';

/** The state of a pipe that has been approved. */
export const PIPE_APPROVED: SerialApprovalStatus = pipeStatusAfter('APPROVE');
