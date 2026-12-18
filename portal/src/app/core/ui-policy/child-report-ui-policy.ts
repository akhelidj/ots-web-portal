import {
  AppRole,
  ChildReportStatus,
  APP_ROLES,
  CHILD_REPORT_STATUSES,
  REPORT_STATUSES,
} from '../constants/app.constants';

export interface ChildReportUiPolicyContext {
  role: AppRole;
  reportStatus: ChildReportStatus;
  parentReportStatus: string;
  isOffline: boolean;
  syncState?: 'SYNCED' | 'PENDING' | 'CONFLICT';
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

export interface ChildReportUiState {
  actions: Record<string, ActionState>;
  fieldModes: Record<string, 'hidden' | 'readonly' | 'editable'>;
  banners: Banner[];
  transitionChoices: TransitionOption[];
}

const ADMIN_LIKE: AppRole[] = [APP_ROLES.ADMIN, APP_ROLES.SUPERVISOR];
const INSPECTING: AppRole[] = [APP_ROLES.INSPECTOR, ...ADMIN_LIKE];

/** What each role may move a rework report to, by status. CLOSED is terminal: nothing is offered. */
const MOVES: Partial<
  Record<
    ChildReportStatus,
    {
      roles: AppRole[];
      toStatus: string;
      label: string;
      requiresReason: boolean;
    }[]
  >
> = {
  [CHILD_REPORT_STATUSES.DRAFT]: [
    {
      roles: INSPECTING,
      toStatus: CHILD_REPORT_STATUSES.IN_INSPECTION,
      label: 'Start Inspection',
      requiresReason: false,
    },
  ],
  [CHILD_REPORT_STATUSES.IN_INSPECTION]: [
    {
      roles: INSPECTING,
      toStatus: CHILD_REPORT_STATUSES.PENDING_APPROVAL,
      label: 'Submit for Approval',
      requiresReason: false,
    },
  ],
  [CHILD_REPORT_STATUSES.PENDING_APPROVAL]: [
    {
      roles: ADMIN_LIKE,
      toStatus: CHILD_REPORT_STATUSES.APPROVED,
      label: 'Approve',
      requiresReason: false,
    },
  ],
  [CHILD_REPORT_STATUSES.APPROVED]: [
    {
      roles: ADMIN_LIKE,
      toStatus: CHILD_REPORT_STATUSES.CLOSED,
      label: 'Close',
      requiresReason: false,
    },
    {
      roles: ADMIN_LIKE,
      toStatus: CHILD_REPORT_STATUSES.IN_INSPECTION,
      label: 'Reopen (Revision)',
      requiresReason: true,
    },
  ],
};

function banners(ctx: ChildReportUiPolicyContext): Banner[] {
  const out: Banner[] = [];
  if (ctx.syncState === 'CONFLICT') {
    out.push({
      type: 'error',
      message:
        'Sync Conflict: Record has been modified elsewhere. Please resolve or discard local changes.',
    });
  }
  if (ctx.reportStatus === CHILD_REPORT_STATUSES.PENDING_APPROVAL) {
    out.push({
      type: 'info',
      message: 'Pending Approval. Inspector edits locked.',
    });
  }
  if (ctx.reportStatus === CHILD_REPORT_STATUSES.APPROVED) {
    out.push({
      type: 'info',
      message:
        'Locked: Approved.' +
        (ADMIN_LIKE.includes(ctx.role)
          ? ' Admin edits create a Revision.'
          : ''),
    });
  }
  if (ctx.reportStatus === CHILD_REPORT_STATUSES.DRAFT) {
    out.push({
      type: 'info',
      message: 'Draft. Start the inspection before inspecting serials.',
    });
  }
  return out;
}

export function getChildReportUiState(
  ctx: ChildReportUiPolicyContext,
): ChildReportUiState {
  const state: ChildReportUiState = {
    actions: {},
    fieldModes: {
      inspectionData: 'readonly',
      disposition: 'readonly',
    },
    banners: [],
    transitionChoices: [],
  };

  if (ctx.parentReportStatus === REPORT_STATUSES.CLOSED) {
    state.banners.push({
      type: 'warning',
      message:
        'Parent Report is Closed. Modifications to Child Report are disabled.',
    });
    return state;
  }

  state.banners = banners(ctx);
  if (ctx.syncState === 'CONFLICT') return state;

  // Edit rules mirror the server's child workflow matrix: serials are inspected only while
  // the child is IN_INSPECTION (a DRAFT child must be started first).
  if (
    ctx.reportStatus === CHILD_REPORT_STATUSES.IN_INSPECTION &&
    INSPECTING.includes(ctx.role)
  ) {
    state.fieldModes['inspectionData'] = 'editable';
    state.fieldModes['disposition'] = 'editable';
  }

  state.transitionChoices = (MOVES[ctx.reportStatus] ?? [])
    .filter((m) => m.roles.includes(ctx.role))
    .map(({ roles: _roles, ...option }) => ({ ...option, enabled: true }));

  return state;
}
