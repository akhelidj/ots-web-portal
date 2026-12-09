import { REPORT_STATUSES } from '@portal/core/constants/app.constants';

/**
 * Whether a report currently stands approved (or closed after approval). Only then does it
 * have an approver and a supervisor sign-off date: a report reopened back into inspection
 * has neither until it is approved again, whatever its transition history says.
 */
export function standsApproved(status: string | null | undefined): boolean {
  return (
    status === REPORT_STATUSES.APPROVED || status === REPORT_STATUSES.CLOSED
  );
}
