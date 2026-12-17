import {
  TemplateApprovalStatus,
  TemplateStatus,
  UserRole,
} from '@prisma/client';

/**
 * The life of one template version, in two parts that are written only here.
 *
 * Gate (`approvalStatus`): an admin upload is approved at birth, anyone else's waits for an
 * admin. A rejected version is not a dead end: defining it again resubmits it.
 * - APPROVE, REJECT: the admin's verdict on a pending version
 * - REDEFINE: its author saved a new definition for a rejected version
 *
 * Use (`status`): an active version can be retired, and a retired one can be brought back
 * when the version that displaced it is deleted.
 * - DEPRECATE, REACTIVATE
 */
export type TemplateGateEvent = 'APPROVE' | 'REJECT' | 'REDEFINE';
export type TemplateUseEvent = 'DEPRECATE' | 'REACTIVATE';

export const TEMPLATE_GATE: Record<
  TemplateApprovalStatus,
  Partial<Record<TemplateGateEvent, TemplateApprovalStatus>>
> = {
  PENDING_APPROVAL: { APPROVE: 'APPROVED', REJECT: 'REJECTED' },
  APPROVED: {},
  // A rejected version can be rejected again, with a new reason.
  REJECTED: { REDEFINE: 'PENDING_APPROVAL', REJECT: 'REJECTED' },
};

export const TEMPLATE_USE: Record<
  TemplateStatus,
  Partial<Record<TemplateUseEvent, TemplateStatus>>
> = {
  ACTIVE: { DEPRECATE: 'DEPRECATED' },
  DEPRECATED: { REACTIVATE: 'ACTIVE' },
};

export function nextGateStatus(
  from: TemplateApprovalStatus,
  event: TemplateGateEvent,
): TemplateApprovalStatus | null {
  return TEMPLATE_GATE[from][event] ?? null;
}

export function nextUseStatus(
  from: TemplateStatus,
  event: TemplateUseEvent,
): TemplateStatus | null {
  return TEMPLATE_USE[from][event] ?? null;
}

/** A new version starts active; an admin's is approved at once, anyone else's waits. */
export const TEMPLATE_BIRTH_USE: TemplateStatus = 'ACTIVE';
export function templateBirthGate(uploader: UserRole): TemplateApprovalStatus {
  return uploader === UserRole.ADMIN ? 'APPROVED' : 'PENDING_APPROVAL';
}

/** The gate after `event`; for callers that already checked the move is legal. */
export function moveGate(
  from: TemplateApprovalStatus,
  event: TemplateGateEvent,
): TemplateApprovalStatus {
  const to = nextGateStatus(from, event);
  if (!to)
    throw new Error(`Template gate: ${event} is not allowed from ${from}`);
  return to;
}

/** The use state after `event`; for callers that already checked the move is legal. */
export function moveUse(
  from: TemplateStatus,
  event: TemplateUseEvent,
): TemplateStatus {
  const to = nextUseStatus(from, event);
  if (!to)
    throw new Error(`Template use: ${event} is not allowed from ${from}`);
  return to;
}
