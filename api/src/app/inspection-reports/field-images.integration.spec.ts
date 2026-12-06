/**
 * Integration: pictures for `image` template fields. Only real PNG/JPEG files are taken, they
 * belong to one report, and nothing changes once the report is approved.
 */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InspectionReportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LocalAttachmentStorage } from '../storage/local-attachment.storage';
import { FieldImagesService } from './field-images.service';
import {
  resetInspectionDomain,
  seedActiveTemplate,
  seedCustomer,
  seedTenant,
} from '../../../test/seed-helpers';

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(32),
]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0]);

describe('field images [integration]', () => {
  let prisma: PrismaService;
  let storage: LocalAttachmentStorage;
  let service: FieldImagesService;
  let tenantId: string;
  let reportId: string;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    storage = new LocalAttachmentStorage();
    service = new FieldImagesService(prisma, storage);
  });
  afterAll(async () => {
    await resetInspectionDomain(prisma);
    await prisma?.onModuleDestroy();
  });
  beforeEach(async () => {
    await resetInspectionDomain(prisma);
    tenantId = (await seedTenant(prisma)).id;
    const customer = await seedCustomer(prisma, tenantId);
    await seedActiveTemplate(prisma, tenantId, 'IMG_TEST', {
      definitionJson: { templateKey: 'IMG_TEST', fields: [] },
    });
    const report = await prisma.inspectionReport.create({
      data: {
        tenantId,
        customerId: customer.id,
        poNumber: 'PO-1',
        reportNumber: 'R-1',
        templateKey: 'IMG_TEST',
        templateVersion: 1,
        templateHash: 'h',
      } as never,
    });
    reportId = report.id;
  });

  it('stores a PNG and a JPEG, and loads them back by id', async () => {
    const a = await service.add(tenantId, reportId, {
      originalname: 'a.png',
      buffer: PNG,
    });
    const b = await service.add(tenantId, reportId, {
      originalname: 'b.jpg',
      buffer: JPEG,
    });
    const loaded = await service.load(tenantId, reportId, [a.id, b.id]);
    expect(loaded.get(a.id)?.contentType).toBe('image/png');
    expect(loaded.get(a.id)?.bytes.equals(PNG)).toBe(true);
    expect(loaded.get(b.id)?.contentType).toBe('image/jpeg');
  });

  it('refuses anything that is not a PNG or JPEG, whatever its name says', async () => {
    await expect(
      service.add(tenantId, reportId, {
        originalname: 'photo.png',
        buffer: Buffer.from('<svg></svg>'),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.fieldImage.count()).toBe(0);
  });

  it('does not hand out a picture through another report or tenant', async () => {
    const a = await service.add(tenantId, reportId, {
      originalname: 'a.png',
      buffer: PNG,
    });
    expect((await service.load(tenantId, 'other-report', [a.id])).size).toBe(0);
    expect((await service.load('other-tenant', reportId, [a.id])).size).toBe(0);
    await expect(
      service.remove('other-tenant', reportId, a.id),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('removes the row and the file, and audits it', async () => {
    const a = await service.add(tenantId, reportId, {
      originalname: 'a.png',
      buffer: PNG,
    });
    await service.remove(tenantId, reportId, a.id, 'u1');
    expect(await prisma.fieldImage.count()).toBe(0);
    expect((await service.load(tenantId, reportId, [a.id])).size).toBe(0);
    expect(
      await prisma.auditLog.count({
        where: { entity: 'FieldImage', action: 'DELETE', entityId: a.id },
      }),
    ).toBe(1);
  });

  it('is locked once the report is approved', async () => {
    const a = await service.add(tenantId, reportId, {
      originalname: 'a.png',
      buffer: PNG,
    });
    await prisma.inspectionReport.update({
      where: { id: reportId },
      data: { status: InspectionReportStatus.APPROVED },
    });
    await expect(
      service.add(tenantId, reportId, { originalname: 'b.png', buffer: PNG }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.remove(tenantId, reportId, a.id),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.fieldImage.count()).toBe(1);
  });
});
