import { REPORT_STATUSES } from '@portal/core/constants/app.constants';
import { standsApproved } from './report-approval';

describe('standsApproved', () => {
  it('is true for approved and closed reports', () => {
    expect(standsApproved(REPORT_STATUSES.APPROVED)).toBe(true);
    expect(standsApproved(REPORT_STATUSES.CLOSED)).toBe(true);
  });

  it('is false for a report reopened into inspection or still in progress', () => {
    expect(standsApproved(REPORT_STATUSES.IN_INSPECTION)).toBe(false);
    expect(standsApproved(REPORT_STATUSES.PENDING_APPROVAL)).toBe(false);
    expect(standsApproved(REPORT_STATUSES.DRAFT)).toBe(false);
    expect(standsApproved(undefined)).toBe(false);
  });
});
