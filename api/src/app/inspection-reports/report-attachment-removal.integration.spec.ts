/**
 * Integration — a mistaken upload can be removed (row + stored file), until the report is locked.
 */
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { InspectionReportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { InspectionReportsService } from './inspection-reports.service';
import { FilesService } from '../files/files.service';
import {
  resetInspectionDomain,
  seedActiveTemplate,
  seedCustomer,
  seedTenant,
} from '../../../test/seed-helpers';

describe('attachment removal [integration]', () => {
  let prisma: PrismaService;
  let service: InspectionReportsService;
  let tenantId: string;
  let reportId: string;
  const removeBinary = jest.fn();

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    const files = {
      removeAttachmentBinary: removeBinary,
    } as unknown as FilesService;
    service = new InspectionReportsService(prisma, files, undefined as never);
  });
  afterAll(async () => {
    await resetInspectionDomain(prisma);
    await prisma?.onModuleDestroy();
  });
  beforeEach(async () => {
    removeBinary.mockReset();
    await resetInspectionDomain(prisma);
    tenantId = (await seedTenant(prisma)).id;
    const customer = await seedCustomer(prisma, tenantId);
    await seedActiveTemplate(prisma, tenantId, 'ATT_TEST', {
      definitionJson: { templateKey: 'ATT_TEST', fields: [] },
    });
    const report = await prisma.inspectionReport.create({
      data: {
        tenantId,
        customerId: customer.id,
        poNumber: 'PO-1',
        reportNumber: 'R-1',
        templateKey: 'ATT_TEST',
        templateVersion: 1,
        templateHash: 'h',
      } as never,
    });
    reportId = report.id;
  });

  const addRow = () =>
    prisma.attachment.create({
      data: { filename: 'oops.pdf', url: '/x', inspectionReportId: reportId },
    });

  it('deletes the row and the stored file, and audits it', async () => {
    const att = await addRow();
    await service.removeAttachment(tenantId, reportId, att.id, 'u1');
    expect(await prisma.attachment.count()).toBe(0);
    expect(removeBinary).toHaveBeenCalledWith(
      expect.objectContaining({ reportId, attachmentId: att.id }),
    );
    expect(
      await prisma.auditLog.count({
        where: { entity: 'Attachment', action: 'DELETE', entityId: att.id },
      }),
    ).toBe(1);
  });

  it('404s for an attachment of another report or tenant', async () => {
    const att = await addRow();
    await expect(
      service.removeAttachment('other-tenant', reportId, att.id),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      service.removeAttachment(tenantId, reportId, 'nope'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.attachment.count()).toBe(1);
  });

  it('refuses once the report is approved', async () => {
    const att = await addRow();
    await prisma.inspectionReport.update({
      where: { id: reportId },
      data: { status: InspectionReportStatus.APPROVED },
    });
    await expect(
      service.removeAttachment(tenantId, reportId, att.id),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await prisma.attachment.count()).toBe(1);
  });
});
