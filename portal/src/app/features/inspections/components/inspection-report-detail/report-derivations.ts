/**
 * Values the report screen derives from the report and its history. Pure, so each can be
 * tested without the screen.
 */
import { formatDate } from '@angular/common';
import { REPORT_STATUSES } from '@portal/core/constants/app.constants';
import { SystemRoleValues } from '@portal/core/schemas/definition-to-form-schema';
import {
  LocalInspectionReport,
  LocalTransitionLog,
} from '@portal/core/offline/models/types';
import { standsApproved } from './report-approval';

/** Oldest first. */
export function sortedByTime(logs: LocalTransitionLog[]): LocalTransitionLog[] {
  return [...logs].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  );
}

/** For a report on hold: the status it was held from, and why. */
export function holdDetails(
  report: Pick<LocalInspectionReport, 'status'>,
  logs: LocalTransitionLog[],
): { previousStatus: string | null; onHoldReason: string | null } {
  if (report.status !== REPORT_STATUSES.ON_HOLD || logs.length === 0) {
    return { previousStatus: null, onHoldReason: null };
  }
  const toHold = [...logs]
    .sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    )
    .find((l) => l.toStatus === REPORT_STATUSES.ON_HOLD);
  return {
    previousStatus: toHold ? toHold.fromStatus : null,
    onHoldReason: toHold ? toHold.reason || null : null,
  };
}

/** The date of the newest move to any of the statuses, or '' when there is none. */
export function latestTransitionDate(
  logs: LocalTransitionLog[],
  statuses: string[],
): string {
  let best = -Infinity;
  for (const l of logs) {
    if (!statuses.includes(String(l.toStatus)) || !l.timestamp) continue;
    const t = new Date(l.timestamp).getTime();
    if (!Number.isNaN(t) && t > best) best = t;
  }
  return Number.isFinite(best) ? formatDate(best, 'mediumDate', 'en-US') : '';
}

/**
 * The system-owned (roled) header values, from the names already worked out plus the
 * report's own fields. A roled field's row reads straight from this map; 'N/A' (the
 * no-actor sentinel) becomes a neutral pending state naming what it waits on.
 */
export function buildSystemRoleValues(input: {
  report: LocalInspectionReport | null;
  logs: LocalTransitionLog[];
  customerName: string;
  inspectedByName: string;
  approvedByName: string;
}): SystemRoleValues {
  const {
    report: r,
    logs,
    customerName,
    inspectedByName,
    approvedByName,
  } = input;

  const inspectorSignedOn = latestTransitionDate(logs, [
    REPORT_STATUSES.PENDING_APPROVAL,
  ]);
  // A report reopened into inspection is no longer signed off by a supervisor.
  const supervisorSignedOn = standsApproved(r?.status)
    ? latestTransitionDate(logs, [
        REPORT_STATUSES.APPROVED,
        REPORT_STATUSES.CLOSED,
      ])
    : '';
  const dateValue = r?.updatedAt
    ? formatDate(r.updatedAt, 'mediumDate', 'en-US')
    : '';
  const reportNumberValue = r?.reportNumber?.trim() || '';
  const poNumberValue = r?.poNumber?.trim() || '';

  return {
    // Set-at-creation roles: the report already carries these once it exists, so they are
    // never pending in practice, but keep the neutral pending fallback for a not-yet-
    // assigned value rather than showing a blank cell.
    customer: {
      value: customerName,
      pending: customerName === 'N/A',
      pendingLabel: 'Awaiting customer',
      source: 'Set at creation',
    },
    reportNumber: {
      value: reportNumberValue,
      pending: !reportNumberValue,
      pendingLabel: 'Assigned on first sync',
      source: 'Set at creation',
    },
    poNumber: {
      value: poNumberValue,
      pending: !poNumberValue,
      pendingLabel: 'Awaiting PO number',
      source: 'Set at creation',
    },
    inspector: {
      value: inspectedByName,
      pending: inspectedByName === 'N/A',
      pendingLabel: 'Awaiting inspection',
      source: 'Set at inspection',
    },
    supervisor: {
      value: approvedByName,
      pending: approvedByName === 'N/A',
      pendingLabel: 'Awaiting approval',
      source: 'Set at approval',
    },
    inspectionDate: {
      value: dateValue,
      pending: !dateValue,
      pendingLabel: 'Set on first save',
      source: 'Set automatically',
    },
    // Not entered anywhere: the inspector's account signature is frozen at submission and
    // placed on the exported workbook. Always a neutral pending state.
    inspectorSignature: {
      value: '',
      pending: true,
      pendingLabel: 'Applied at export',
      source: "From the inspector's account signature",
    },
    // Same: the approving supervisor's account signature is frozen at approval.
    supervisorSignature: {
      value: '',
      pending: true,
      pendingLabel: 'Applied at export',
      source: "From the approver's account signature",
    },
    // Dates beside the two signatures: read from the transition log, never typed.
    inspectorSignatureDate: {
      value: inspectorSignedOn,
      pending: !inspectorSignedOn,
      pendingLabel: 'Set when submitted',
      source: 'Set at submission',
    },
    supervisorSignatureDate: {
      value: supervisorSignedOn,
      pending: !supervisorSignedOn,
      pendingLabel: 'Set when approved',
      source: 'Set at approval',
    },
  };
}
