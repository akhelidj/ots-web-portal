/**
 * Integration: a returned joint does not block approval forever. A batch that was partly
 * returned stays RETURNED as history; once every serial is approved (the returned one in a
 * later batch) the report approves by itself. Also the child report goes back to inspection
 * when one of its serials is returned, so the serial can be corrected.
 */
import {
  ChildReportStatus,
  InspectionReportStatus,
  SerialApprovalStatus,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { RevisionService } from '../revision/revision.service';
import { InspectionReportsService } from './inspection-reports.service';
import { ChildReportsService } from '../child-reports/child-reports.service';
import { ReworkRulesInterpreter } from '../child-reports/rework-rules.interpreter';
import {
  makeFilesServiceStub,
  resetInspectionDomain,
  seedActiveTemplate,
  seedCustomer,
  seedTenant,
} from '../../../test/seed-helpers';

describe('approval batch return [integration]', () => {
  let prisma: PrismaService;
  let reports: InspectionReportsService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    reports = new InspectionReportsService(
      prisma,
      makeFilesServiceStub(),
      new RevisionService(prisma),
    );
  });
  afterAll(async () => {
    await resetInspectionDomain(prisma);
    await prisma?.onModuleDestroy();
  });
  beforeEach(() => resetInspectionDomain(prisma));

  async function setup() {
    const tenant = await seedTenant(prisma);
    const customer = await seedCustomer(prisma, tenant.id);
    await seedActiveTemplate(prisma, tenant.id, 'RET_TEST', {
      definitionJson: { templateKey: 'RET_TEST', fields: [] },
    });
    const user = await prisma.user.create({
      data: {
        email: 'returner@test.local',
        role: UserRole.ADMIN,
        tenantId: tenant.id,
        passwordHash: 'x',
      },
    });
    const report = await prisma.inspectionReport.create({
      data: {
        tenantId: tenant.id,
        customerId: customer.id,
        poNumber: 'PO-RET',
        reportNumber: 'R-RET',
        templateKey: 'RET_TEST',
        templateVersion: 1,
        templateHash: 'h',
        status: InspectionReportStatus.IN_INSPECTION,
      } as never,
    });
    return { tenant, user, report };
  }

  const version = async (id: string) =>
    (await prisma.inspectionReport.findUniqueOrThrow({ where: { id } }))
      .version;

  it('approves the report after a partly returned batch is corrected and approved', async () => {
    const { tenant, user, report } = await setup();
    const mk = (serial: string) =>
      prisma.serialNumber.create({
        data: {
          tenantId: tenant.id,
          inspectionReportId: report.id,
          serial,
          approvalStatus: SerialApprovalStatus.INSPECTED_DRAFT,
        } as never,
      });
    const [a, b] = [await mk('A'), await mk('B')];

    const submit = async (ids: string[]) =>
      (
        (await reports.submitForApproval(tenant.id, report.id, user.id, {
          serialNumberIds: ids,
          reportVersion: await version(report.id),
        })) as { batch: { id: string } }
      ).batch.id;
    const batchVersion = async (id: string) =>
      (
        await prisma.inspectionApprovalBatch.findUniqueOrThrow({
          where: { id },
        })
      ).version;

    const first = await submit([a.id, b.id]);
    await reports.approveBatch(tenant.id, report.id, first, user.id, {
      batchVersion: await batchVersion(first),
      reportVersion: await version(report.id),
      serialNumberIds: [a.id],
    });
    await reports.returnBatch(tenant.id, report.id, first, user.id, {
      batchVersion: await batchVersion(first),
      reportVersion: await version(report.id),
      serialNumberIds: [b.id],
      reason: 'recheck',
    });
    expect(
      (
        await prisma.inspectionApprovalBatch.findUniqueOrThrow({
          where: { id: first },
        })
      ).status,
    ).toBe('RETURNED');

    const second = await submit([b.id]);
    await reports.approveBatch(tenant.id, report.id, second, user.id, {
      batchVersion: await batchVersion(second),
      reportVersion: await version(report.id),
      serialNumberIds: [b.id],
    });

    const after = await prisma.inspectionReport.findUniqueOrThrow({
      where: { id: report.id },
    });
    expect(after.status).toBe(InspectionReportStatus.APPROVED);
  });

  it('puts a pending child back in inspection when one of its serials is returned', async () => {
    const { tenant, user, report } = await setup();
    const sn = await prisma.serialNumber.create({
      data: {
        tenantId: tenant.id,
        inspectionReportId: report.id,
        serial: 'A',
        approvalStatus: SerialApprovalStatus.APPROVED,
      } as never,
    });
    const child = await prisma.childReport.create({
      data: {
        tenantId: tenant.id,
        inspectionReportId: report.id,
        reportNumber: 'R-RET-RW',
        type: 'REWORK',
        status: ChildReportStatus.IN_INSPECTION,
      } as never,
    });
    await prisma.childReportSerialNumber.create({
      data: {
        childReportId: child.id,
        serialNumberId: sn.id,
        approvalStatus: SerialApprovalStatus.INSPECTED_DRAFT,
      } as never,
    });
    const submitted = (await reports.submitForApproval(
      tenant.id,
      report.id,
      user.id,
      {
        serialNumberIds: [sn.id],
        reportVersion: await version(report.id),
        childReportId: child.id,
      },
    )) as { batch: { id: string; version: number } };
    expect(
      (await prisma.childReport.findUniqueOrThrow({ where: { id: child.id } }))
        .status,
    ).toBe(ChildReportStatus.PENDING_APPROVAL);

    await reports.returnBatch(
      tenant.id,
      report.id,
      submitted.batch.id,
      user.id,
      {
        batchVersion: submitted.batch.version,
        reportVersion: await version(report.id),
        serialNumberIds: [sn.id],
        reason: 'redo',
      },
    );
    expect(
      (await prisma.childReport.findUniqueOrThrow({ where: { id: child.id } }))
        .status,
    ).toBe(ChildReportStatus.IN_INSPECTION);

    // The child's history shows the return, with the actor named for staff and hidden for a customer.
    const childReports = new ChildReportsService(
      prisma,
      new ReworkRulesInterpreter(prisma),
    );
    const staff = await childReports.getTransitions(tenant.id, child.id);
    expect(staff[0]).toMatchObject({
      fromStatus: ChildReportStatus.PENDING_APPROVAL,
      toStatus: ChildReportStatus.IN_INSPECTION,
      userId: user.id,
    });
    const asCustomer = await childReports.getTransitions(
      tenant.id,
      child.id,
      report.customerId ?? undefined,
      true,
    );
    expect(asCustomer[0]).toMatchObject({ userId: null, userName: null });
    await expect(
      childReports.getTransitions(tenant.id, child.id, 'another-customer'),
    ).rejects.toThrow('Child Report not found');
  });
});
