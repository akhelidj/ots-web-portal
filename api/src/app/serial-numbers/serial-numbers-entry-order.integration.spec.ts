/**
 * Pipes list in the order they were written, whatever they are renamed to.
 */
import { PrismaService } from '../prisma/prisma.service';
import { SerialNumbersService } from './serial-numbers.service';
import {
  resetInspectionDomain,
  seedTenant,
  seedActiveTemplate,
  seedInspectionReport,
} from '../../../test/seed-helpers';

describe('SerialNumbersService entry order [integration]', () => {
  let prisma: PrismaService;
  let service: SerialNumbersService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    service = new SerialNumbersService(prisma);
  });

  afterAll(async () => {
    await prisma?.onModuleDestroy();
  });

  beforeEach(() => resetInspectionDomain(prisma));

  it('lists 5, 1, 2 as written, and keeps the place of a renamed pipe', async () => {
    const tenant = await seedTenant(prisma);
    await seedActiveTemplate(prisma, tenant.id, 'DRILL_PIPE_REPORT');
    const report = await seedInspectionReport(prisma, tenant.id, {});

    await service.createSerialNumber(tenant.id, report.id, 'user-1', {
      items: [
        { clientRef: 'a', serialNumber: '5' },
        { clientRef: 'b', serialNumber: '1' },
        { clientRef: 'c', serialNumber: '2' },
      ],
    });

    const asUser = { tenantId: tenant.id, role: 'ADMIN' } as never;
    const first = await service.getSerialNumbers(asUser, report.id);
    expect(first.map((s) => s.serialNumber)).toEqual(['5', '1', '2']);

    await service.updateSerialNumber(
      tenant.id,
      first[1].id,
      'user-1',
      { serialNumber: '10' },
      first[1].version,
    );

    const after = await service.getSerialNumbers(asUser, report.id);
    expect(after.map((s) => s.serialNumber)).toEqual(['5', '10', '2']);
  });
});
