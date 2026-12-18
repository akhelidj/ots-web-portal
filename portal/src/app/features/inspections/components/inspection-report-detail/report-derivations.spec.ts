import {
  LocalInspectionReport,
  LocalTransitionLog,
} from '@portal/core/offline/models/types';
import {
  buildSystemRoleValues,
  holdDetails,
  latestTransitionDate,
  sortedByTime,
} from './report-derivations';

const log = (
  toStatus: string,
  timestamp: string,
  extra: Partial<LocalTransitionLog> = {},
) => ({ toStatus, timestamp, fromStatus: 'X', ...extra }) as LocalTransitionLog;

const logs = [
  log('IN_INSPECTION', '2026-01-03T00:00:00Z'),
  log('ON_HOLD', '2026-01-02T00:00:00Z', {
    fromStatus: 'RECEIVED',
    reason: 'a',
  }),
  log('ON_HOLD', '2026-01-04T00:00:00Z', {
    fromStatus: 'IN_INSPECTION',
    reason: 'b',
  }),
];

describe('report derivations', () => {
  it('sorts oldest first', () => {
    expect(sortedByTime(logs).map((l) => l.timestamp.slice(0, 10))).toEqual([
      '2026-01-02',
      '2026-01-03',
      '2026-01-04',
    ]);
  });

  it('names where a held report came from and why, from the newest hold', () => {
    expect(holdDetails({ status: 'ON_HOLD' }, logs)).toEqual({
      previousStatus: 'IN_INSPECTION',
      onHoldReason: 'b',
    });
  });

  it('has no hold details unless the report is on hold and has history', () => {
    const none = { previousStatus: null, onHoldReason: null };
    expect(holdDetails({ status: 'DRAFT' }, logs)).toEqual(none);
    expect(holdDetails({ status: 'ON_HOLD' }, [])).toEqual(none);
  });

  it('dates the newest move to the given statuses', () => {
    expect(latestTransitionDate(logs, ['ON_HOLD'])).toBe('Jan 4, 2026');
    expect(latestTransitionDate(logs, ['APPROVED'])).toBe('');
  });

  it('marks values pending until someone acted', () => {
    const v = buildSystemRoleValues({
      report: {
        status: 'DRAFT',
        reportNumber: ' ',
        poNumber: 'PO1',
      } as LocalInspectionReport,
      logs: [],
      customerName: 'N/A',
      inspectedByName: 'N/A',
      approvedByName: 'N/A',
    });
    expect(v['customer']).toMatchObject({ pending: true });
    expect(v['reportNumber']).toMatchObject({ pending: true });
    expect(v['poNumber']).toMatchObject({ value: 'PO1', pending: false });
    expect(v['supervisor']).toMatchObject({ pending: true });
    expect(v['supervisorSignatureDate']).toMatchObject({
      value: '',
      pending: true,
    });
  });

  it('dates the supervisor sign off only while the report stands approved', () => {
    const base = {
      logs: [log('APPROVED', '2026-02-01T00:00:00Z')],
      customerName: 'C',
      inspectedByName: 'I',
      approvedByName: 'A',
    };
    const approved = buildSystemRoleValues({
      ...base,
      report: { status: 'APPROVED' } as LocalInspectionReport,
    });
    const reopened = buildSystemRoleValues({
      ...base,
      report: { status: 'IN_INSPECTION' } as LocalInspectionReport,
    });
    expect(approved['supervisorSignatureDate']).toMatchObject({
      value: 'Feb 1, 2026',
    });
    expect(reopened['supervisorSignatureDate']).toMatchObject({ value: '' });
  });
});
