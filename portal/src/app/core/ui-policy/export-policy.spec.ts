import {
  APP_ROLES,
  REPORT_STATUSES,
} from '@portal/core/constants/app.constants';
import { getInspectionReportUiState } from './inspection-report-ui-policy';

describe('export access', () => {
  const statuses = Object.values(REPORT_STATUSES);
  const staff = [
    APP_ROLES.ADMIN,
    APP_ROLES.SUPERVISOR,
    APP_ROLES.INSPECTOR,
    APP_ROLES.RECEIVER,
  ];
  const actions = (role: string, reportStatus: string, isOffline = false) =>
    getInspectionReportUiState({
      role,
      reportStatus,
      isOffline,
      syncState: 'SYNCED',
    } as never).actions;

  it.each(staff)('lets %s export at every status', (role) => {
    for (const status of statuses) {
      expect(actions(role, status)['ADMIN_EXPORT']).toMatchObject({
        visible: true,
        enabled: true,
      });
    }
  });

  it('lets a customer export only when Approved or Closed', () => {
    const enabled = statuses.filter(
      (s) => actions(APP_ROLES.CUSTOMER, s)['CUSTOMER_EXPORT']?.enabled,
    );
    expect(enabled.sort()).toEqual(
      [REPORT_STATUSES.APPROVED, REPORT_STATUSES.CLOSED].sort(),
    );
  });

  it('needs a connection', () => {
    expect(
      actions(APP_ROLES.ADMIN, REPORT_STATUSES.DRAFT, true)['ADMIN_EXPORT'],
    ).toMatchObject({ enabled: false });
  });
});
