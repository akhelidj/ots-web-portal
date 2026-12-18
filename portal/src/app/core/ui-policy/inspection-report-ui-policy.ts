import {
  AppRole,
  ReportStatus,
  APP_ROLES,
  REPORT_STATUSES,
} from '../constants/app.constants';

export interface UiPolicyContext {
  role: AppRole;
  reportStatus: ReportStatus;
  isOffline: boolean;
  hasValidationIssues?: boolean;
  syncState?: 'SYNCED' | 'PENDING' | 'CONFLICT' | 'ERROR';
  previousStatus?: string | null;
  onHoldReason?: string | null;
  version?: number;
}

export interface ActionState {
  visible: boolean;
  enabled: boolean;
  disabledReason?: string;
  requiresReason?: boolean;
}

export interface TransitionOption {
  toStatus: string;
  requiresReason: boolean;
  enabled: boolean;
  disabledReason?: string;
  label: string;
}

export interface Banner {
  type: 'info' | 'warning' | 'error' | 'success';
  message: string;
}

export interface InspectionReportUiState {
  actions: Record<string, ActionState>;
  fieldModes: Record<string, 'hidden' | 'readonly' | 'editable'>;
  banners: Banner[];
  transitionChoices: TransitionOption[];
}

type Role = AppRole;
type Status = ReportStatus;
type FieldMode = 'hidden' | 'readonly' | 'editable';

// SUPERVISOR has the same powers as ADMIN on a report.
const ADMIN_LIKE: Role[] = [APP_ROLES.ADMIN, APP_ROLES.SUPERVISOR];
const STAFF: Role[] = [
  APP_ROLES.ADMIN,
  APP_ROLES.SUPERVISOR,
  APP_ROLES.INSPECTOR,
  APP_ROLES.RECEIVER,
];

const hidden = (): ActionState => ({ visible: false, enabled: false });
const allowed = (extra: Partial<ActionState> = {}): ActionState => ({
  visible: true,
  enabled: true,
  ...extra,
});

const ACTION_KEYS = [
  'IR_CREATE',
  'IR_ADD_SERIAL',
  'IR_EDIT_SERIAL',
  'IR_REMOVE_SERIAL',
  'IR_EDIT_META',
  'SN_EDIT_INSPECTION_DATA',
  'SN_SET_DISPOSITION',
  'CR_CREATE_FROM_REWORK',
  'CUSTOMER_EXPORT',
  'ADMIN_EXPORT',
];

// ---- Banners ---------------------------------------------------------------------------

function banners(ctx: UiPolicyContext): Banner[] {
  const out: Banner[] = [];
  const isAdminLike = ADMIN_LIKE.includes(ctx.role);
  if (ctx.syncState === 'CONFLICT') {
    out.push({
      type: 'error',
      message:
        'Sync Conflict: Record has been modified elsewhere. Please resolve or discard local changes.',
    });
  }
  if (ctx.reportStatus === REPORT_STATUSES.ON_HOLD) {
    out.push({
      type: 'warning',
      message: `On Hold. Reason: ${ctx.onHoldReason || 'Unknown'}. Previous status: ${ctx.previousStatus || 'Unknown'}`,
    });
  }
  if (ctx.reportStatus === REPORT_STATUSES.PENDING_APPROVAL) {
    // Legacy status, should not happen in new batch flow, but kept for UI safety
    out.push({
      type: 'info',
      message: 'Pending Approval. Inspector edits locked.',
    });
  }
  if (ctx.reportStatus === REPORT_STATUSES.APPROVED) {
    out.push({
      type: 'info',
      message:
        'Locked: Approved (exportable).' +
        (isAdminLike ? ' Admin edits create a Revision.' : ''),
    });
  }
  if (ctx.reportStatus === REPORT_STATUSES.CLOSED) {
    out.push({ type: 'info', message: 'Locked: Closed (exportable).' });
  }
  return out;
}

// ---- What each role may edit, by status --------------------------------------------------

interface EditRule {
  roles: Role[];
  fields?: Record<string, FieldMode>;
  actions?: Record<string, ActionState>;
}

const SERIAL_EDITING: EditRule['actions'] = {
  IR_ADD_SERIAL: allowed(),
  IR_EDIT_SERIAL: allowed(),
  IR_REMOVE_SERIAL: allowed(),
};

/** Rules apply in order, so a later rule may refine an earlier one. */
const EDIT_RULES: Partial<Record<Status, EditRule[]>> = {
  [REPORT_STATUSES.DRAFT]: [
    {
      roles: [APP_ROLES.RECEIVER, ...ADMIN_LIKE],
      fields: {
        customerId: 'editable',
        poNumber: 'editable',
        serialNumbers: 'editable',
      },
      actions: SERIAL_EDITING,
    },
  ],
  [REPORT_STATUSES.RECEIVED]: [
    {
      roles: [APP_ROLES.RECEIVER, ...ADMIN_LIKE],
      fields: { serialNumbers: 'editable' },
      actions: SERIAL_EDITING,
    },
  ],
  [REPORT_STATUSES.READY_FOR_CLEANING]: [
    {
      roles: [APP_ROLES.RECEIVER, ...ADMIN_LIKE],
      fields: { serialNumbers: 'editable' },
      actions: SERIAL_EDITING,
    },
  ],
  [REPORT_STATUSES.READY_FOR_INSPECTION]: [
    {
      roles: ADMIN_LIKE,
      fields: { serialNumbers: 'editable' },
      actions: { IR_EDIT_SERIAL: allowed() },
    },
  ],
  [REPORT_STATUSES.IN_INSPECTION]: [
    {
      roles: [APP_ROLES.INSPECTOR, ...ADMIN_LIKE],
      fields: { inspectionData: 'editable', disposition: 'editable' },
      actions: {
        IR_EDIT_META: allowed(),
        SN_EDIT_INSPECTION_DATA: allowed(),
        SN_SET_DISPOSITION: allowed(),
        CR_CREATE_FROM_REWORK: allowed(),
      },
    },
    {
      roles: [APP_ROLES.INSPECTOR],
      actions: { IR_EDIT_SERIAL: allowed({ requiresReason: true }) },
    },
  ],
  [REPORT_STATUSES.APPROVED]: [
    {
      roles: ADMIN_LIKE,
      actions: { ADMIN_EDIT_ANYTIME: allowed({ requiresReason: true }) },
    },
  ],
};

function fieldsAndActions(ctx: UiPolicyContext): {
  fieldModes: Record<string, FieldMode>;
  actions: Record<string, ActionState>;
} {
  const fieldModes: Record<string, FieldMode> = {
    customerId: 'readonly',
    poNumber: 'readonly',
    templateBinding: 'readonly',
    serialNumbers: 'readonly',
    inspectionData: 'readonly',
    disposition: 'readonly',
    childReports: 'readonly',
  };
  const actions: Record<string, ActionState> = {};
  for (const key of ACTION_KEYS) actions[key] = hidden();

  // Job Data edits stay open to Inspector/Supervisor/Admin for the UI button.
  if ([APP_ROLES.INSPECTOR, ...ADMIN_LIKE].includes(ctx.role)) {
    actions['IR_EDIT_SERIAL'] = allowed();
  }

  // A conflicted report is read only until it is resolved.
  if (ctx.syncState !== 'CONFLICT') {
    for (const rule of EDIT_RULES[ctx.reportStatus] ?? []) {
      if (!rule.roles.includes(ctx.role)) continue;
      Object.assign(fieldModes, rule.fields);
      Object.assign(actions, rule.actions);
    }
  }

  Object.assign(actions, exportAction(ctx));
  return { fieldModes, actions };
}

/** Staff export at any stage; a customer only once the report is Approved or Closed. */
function exportAction(ctx: UiPolicyContext): Record<string, ActionState> {
  const isCustomer = ctx.role === APP_ROLES.CUSTOMER;
  if (!isCustomer && !STAFF.includes(ctx.role)) return {};

  const isReady =
    !isCustomer ||
    ctx.reportStatus === REPORT_STATUSES.APPROVED ||
    ctx.reportStatus === REPORT_STATUSES.CLOSED;
  const disabledReason = !isReady
    ? 'Only available when Approved or Closed.'
    : ctx.isOffline
      ? 'Export requires internet connection.'
      : undefined;

  return {
    [isCustomer ? 'CUSTOMER_EXPORT' : 'ADMIN_EXPORT']: {
      visible: true,
      enabled: isReady && !ctx.isOffline,
      disabledReason,
    },
  };
}

// ---- Status moves the screen offers, by status -------------------------------------------

interface MoveRule {
  roles: Role[];
  toStatus: string | ((ctx: UiPolicyContext) => string);
  label: string;
  requiresReason: boolean;
  /** A reason to disable the move, or nothing when it is available. */
  disabledReason?: (ctx: UiPolicyContext) => string | undefined;
}

const move = (
  roles: Role[],
  toStatus: MoveRule['toStatus'],
  label: string,
  requiresReason = false,
  disabledReason?: MoveRule['disabledReason'],
): MoveRule => ({ roles, toStatus, label, requiresReason, disabledReason });

const RECEIVING: Role[] = [APP_ROLES.RECEIVER, ...ADMIN_LIKE];
const INSPECTING: Role[] = [APP_ROLES.INSPECTOR, ...ADMIN_LIKE];
const hold = (roles: Role[] = ADMIN_LIKE) =>
  move(roles, REPORT_STATUSES.ON_HOLD, 'Hold', true);
const close = () => move(ADMIN_LIKE, REPORT_STATUSES.CLOSED, 'Close');

/** The options appear in the order listed. */
const MOVES: Partial<Record<Status, MoveRule[]>> = {
  [REPORT_STATUSES.DRAFT]: [
    move(RECEIVING, REPORT_STATUSES.RECEIVED, 'Receive'),
    hold(),
    close(),
  ],
  [REPORT_STATUSES.RECEIVED]: [
    move(RECEIVING, REPORT_STATUSES.READY_FOR_CLEANING, 'Send to Cleaning'),
    hold(),
    close(),
  ],
  [REPORT_STATUSES.READY_FOR_CLEANING]: [
    move(RECEIVING, REPORT_STATUSES.READY_FOR_INSPECTION, 'Send to Inspection'),
    hold(),
    close(),
  ],
  [REPORT_STATUSES.READY_FOR_INSPECTION]: [
    move(INSPECTING, REPORT_STATUSES.IN_INSPECTION, 'Start Inspection'),
    hold(),
    close(),
  ],
  // Report-level "Submit for Approval" is gone: approval goes through serial number batches.
  [REPORT_STATUSES.IN_INSPECTION]: [hold(INSPECTING), close()],
  // Legacy moves kept for backwards compatibility during rollout.
  [REPORT_STATUSES.PENDING_APPROVAL]: [
    move(ADMIN_LIKE, REPORT_STATUSES.APPROVED, 'Approve', false, (ctx) =>
      ctx.hasValidationIssues ? 'Validation failed.' : undefined,
    ),
    move(ADMIN_LIKE, REPORT_STATUSES.IN_INSPECTION, 'Return', true),
    hold(),
    close(),
  ],
  [REPORT_STATUSES.APPROVED]: [
    hold(),
    close(),
    move(ADMIN_LIKE, REPORT_STATUSES.IN_INSPECTION, 'Reopen (Revision)', true),
  ],
  [REPORT_STATUSES.ON_HOLD]: [
    move(
      ADMIN_LIKE,
      (ctx) => ctx.previousStatus || REPORT_STATUSES.DRAFT,
      'Release Hold',
    ),
    close(),
  ],
  [REPORT_STATUSES.CLOSED]: [
    move(ADMIN_LIKE, REPORT_STATUSES.APPROVED, 'Reopen (Approved)', true),
    move(
      ADMIN_LIKE,
      REPORT_STATUSES.IN_INSPECTION,
      'Reopen (In Inspection)',
      true,
    ),
  ],
};

function transitionChoices(ctx: UiPolicyContext): TransitionOption[] {
  // A conflicted report moves nowhere until it is resolved.
  if (ctx.syncState === 'CONFLICT') return [];

  return (MOVES[ctx.reportStatus] ?? [])
    .filter((rule) => rule.roles.includes(ctx.role))
    .map((rule) => {
      const disabledReason = rule.disabledReason?.(ctx);
      return {
        toStatus:
          typeof rule.toStatus === 'function'
            ? rule.toStatus(ctx)
            : rule.toStatus,
        label: rule.label,
        requiresReason: rule.requiresReason,
        enabled: !disabledReason,
        disabledReason,
      };
    });
}

export function getInspectionReportUiState(
  ctx: UiPolicyContext,
): InspectionReportUiState {
  return {
    ...fieldsAndActions(ctx),
    banners: banners(ctx),
    transitionChoices: transitionChoices(ctx),
  };
}
