import 'reflect-metadata';
import { UserRole } from '@prisma/client';
import { ROLES_KEY } from '../auth/roles.decorator';
import { ChildReportsController } from './child-reports.controller';

/** Writing to a child report is staff only: a CUSTOMER or RECEIVER may only read. */
describe('ChildReportsController roles', () => {
  const proto = ChildReportsController.prototype as unknown as Record<
    string,
    () => void
  >;
  const rolesOf = (method: string): UserRole[] | undefined =>
    Reflect.getMetadata(ROLES_KEY, proto[method]);

  it.each([
    'syncReworkChildReport',
    'updateChildReport',
    'updateChildReportSerialNumber',
  ])('%s is limited to admin, supervisor and inspector', (method) => {
    expect(rolesOf(method)?.slice().sort()).toEqual(
      [UserRole.ADMIN, UserRole.INSPECTOR, UserRole.SUPERVISOR].sort(),
    );
  });

  it.each(['getChildReports', 'getChildReport'])(
    '%s stays readable by every role',
    (method) => {
      expect(rolesOf(method)).toBeUndefined();
    },
  );
});
