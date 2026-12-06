/**
 * Integration — a batch number is never typed into a report (ADR-0014).
 *
 * An equipment row carrying a batch number must come from the inventory (the Equipment page,
 * managed by supervisors and admins). A report keeps its OWN copy of the value, so changing
 * or deleting the inventory tool afterwards never alters the report.
 */
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InspectionReportsService } from './inspection-reports.service';
import { RevisionService } from '../revision/revision.service';
import { EquipmentService } from '../equipment/equipment.service';
import {
  makeFilesServiceStub,
  resetInspectionDomain,
  seedActiveTemplate,
  seedCustomer,
  seedTenant,
} from '../../../test/seed-helpers';

const DEFINITION = {
  templateKey: 'BATCH_TEST',
  templateVersion: 1,
  regions: [{ id: 'serials', marker: '{{sn}}' }],
  fields: [
    {
      key: 'equipment',
      label: 'Equipment',
      type: 'object-list',
      required: false,
      scope: 'header',
    },
    {
      key: 'remarks',
      label: 'Remarks',
      type: 'text',
      required: false,
      scope: 'header',
    },
  ],
};

describe('report equipment batch numbers [integration]', () => {
  let prisma: PrismaService;
  let reports: InspectionReportsService;
  let equipment: EquipmentService;
  let tenantId: string;
  let reportId: string;
  let version: number;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    reports = new InspectionReportsService(
      prisma,
      makeFilesServiceStub(),
      new RevisionService(prisma),
    );
    equipment = new EquipmentService(prisma);
  });
  afterAll(async () => {
    await resetInspectionDomain(prisma);
    await prisma?.onModuleDestroy();
  });
  beforeEach(async () => {
    await resetInspectionDomain(prisma);
    tenantId = (await seedTenant(prisma)).id;
    const customer = await seedCustomer(prisma, tenantId);
    await seedActiveTemplate(prisma, tenantId, 'BATCH_TEST', {
      definitionJson: DEFINITION,
    });
    const report = await reports.createReport(tenantId, 'u1', {
      customerId: customer.id,
      poNumber: 'PO-1',
      templateKey: 'BATCH_TEST',
    });
    reportId = report.id;
    version = report.version;
  });

  const save = async (headerData: Prisma.InputJsonObject) => {
    const updated = await reports.updateReport(
      tenantId,
      reportId,
      'u1',
      { headerData },
      version,
    );
    version = updated.version;
    return updated;
  };
  const stored = async () =>
    (
      await prisma.inspectionReport.findUniqueOrThrow({
        where: { id: reportId },
      })
    ).headerData as Record<string, unknown>;

  it('refuses a batch number that is not in the equipment list, and stores nothing', async () => {
    await equipment.createTool(tenantId, 'u1', {
      name: 'UT gauge',
      number: 'UT-9',
    });
    await expect(
      save({ equipment: [{ name: 'UT gauge', number: 'TYPED-BY-HAND' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      save({ equipment: [{ name: 'Invented', number: 'UT-9' }] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await stored())?.['equipment']).toBeUndefined();
  });

  it('accepts a tool picked from the inventory, and name-only rows (methods) as before', async () => {
    await equipment.createTool(tenantId, 'u1', {
      name: 'UT gauge',
      number: 'UT-9',
    });
    await save({
      equipment: [
        { name: 'UT gauge', number: 'UT-9' },
        { name: 'MPI', number: '' },
      ],
    });
    expect((await stored())['equipment']).toEqual([
      { name: 'UT gauge', number: 'UT-9' },
      { name: 'MPI', number: '' },
    ]);
  });

  it('keeps the value on the report when the inventory tool is later changed or deleted', async () => {
    const tool = await equipment.createTool(tenantId, 'u1', {
      name: 'UT gauge',
      number: 'UT-9',
    });
    await save({ equipment: [{ name: 'UT gauge', number: 'UT-9' }] });

    // the supervisor changes the batch number, then the tool is deleted altogether
    await equipment.updateTool(tenantId, 'u1', tool.id, {
      version: tool.version,
      number: 'UT-10',
    });
    await prisma.tool.deleteMany({ where: { tenantId } });

    expect((await stored())['equipment']).toEqual([
      { name: 'UT gauge', number: 'UT-9' },
    ]);
    // saving the same report again (another field) re-sends the row it already holds: accepted
    await save({
      remarks: 'ok',
      equipment: [{ name: 'UT gauge', number: 'UT-9' }],
    });
    const after = await stored();
    expect(after['remarks']).toBe('ok');
    expect(after['equipment']).toEqual([{ name: 'UT gauge', number: 'UT-9' }]);
  });
});
