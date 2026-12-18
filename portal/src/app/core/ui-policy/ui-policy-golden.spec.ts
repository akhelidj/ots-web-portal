/**
 * Every screen rule for every role, status and sync state, hashed. A refactor of the
 * policies must leave the hash alone; a deliberate rule change updates it (the failure
 * message prints the new one).
 */
import { createHash } from 'crypto';
import { getInspectionReportUiState } from './inspection-report-ui-policy';
import { getChildReportUiState } from './child-report-ui-policy';
import {
  APP_ROLES,
  CHILD_REPORT_STATUSES,
  REPORT_STATUSES,
} from '../constants/app.constants';

const hash = (rows: unknown[]) =>
  createHash('sha256').update(JSON.stringify(rows)).digest('hex');

function reportRows() {
  const rows: unknown[] = [];
  for (const role of Object.values(APP_ROLES))
    for (const reportStatus of Object.values(REPORT_STATUSES))
      for (const syncState of [
        undefined,
        'SYNCED',
        'CONFLICT',
        'ERROR',
      ] as const)
        for (const isOffline of [true, false])
          for (const hasValidationIssues of [undefined, true, false])
            for (const previousStatus of [undefined, 'RECEIVED']) {
              const ctx = {
                role,
                reportStatus,
                syncState,
                isOffline,
                hasValidationIssues,
                previousStatus,
                onHoldReason: 'why',
              };
              rows.push([ctx, getInspectionReportUiState(ctx)]);
            }
  return rows;
}

function childRows() {
  const rows: unknown[] = [];
  for (const role of Object.values(APP_ROLES))
    for (const reportStatus of Object.values(CHILD_REPORT_STATUSES))
      for (const parentReportStatus of [...Object.values(REPORT_STATUSES)])
        for (const syncState of [undefined, 'SYNCED', 'CONFLICT'] as const)
          for (const isOffline of [true, false]) {
            const ctx = {
              role,
              reportStatus,
              parentReportStatus,
              syncState,
              isOffline,
            };
            rows.push([ctx, getChildReportUiState(ctx)]);
          }
  return rows;
}

describe('screen rules, every combination', () => {
  it('report rules are unchanged', () => {
    expect(hash(reportRows())).toBe(
      '63ceefc3c92a4099784615b5ff028d463785e16ad00331b8cd35da63ba719d54',
    );
  });

  it('rework report rules are unchanged', () => {
    expect(hash(childRows())).toBe(
      'e326ceecf155497b75cd59c748a292f595df47d90d3935f8254ac88224a79198',
    );
  });
});
