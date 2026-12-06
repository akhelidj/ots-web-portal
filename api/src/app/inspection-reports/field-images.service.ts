import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InspectionReportStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { recordAudit } from '../common/audit';
import {
  ATTACHMENT_STORAGE,
  AttachmentStorage,
  StorageObjectRef,
} from '../storage/attachment-storage.types';

export const MAX_FIELD_IMAGE_BYTES = 5 * 1024 * 1024;

/** The picture type of a file, read from its first bytes (never from the client's claim). */
export function sniffImageType(
  buffer: Buffer,
): 'image/png' | 'image/jpeg' | null {
  if (
    buffer.length > 8 &&
    buffer
      .subarray(0, 8)
      .equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return 'image/png';
  }
  if (
    buffer.length > 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  return null;
}

/**
 * Pictures for `image` template fields. A field's value in the report is the id of a row
 * here; the bytes sit in the attachment storage under the same id. Online only, like
 * attachments, and locked once the report is approved or closed.
 */
@Injectable()
export class FieldImagesService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(ATTACHMENT_STORAGE) private readonly storage: AttachmentStorage,
  ) {}

  async add(
    tenantId: string,
    reportId: string,
    file: { originalname: string; buffer: Buffer },
    userId?: string,
  ) {
    const report = await this.openReport(tenantId, reportId);
    if (file.buffer.length > MAX_FIELD_IMAGE_BYTES) {
      throw new BadRequestException('The picture is larger than 5 MB.');
    }
    const contentType = sniffImageType(file.buffer);
    if (!contentType) {
      throw new BadRequestException('Only PNG and JPEG pictures are accepted.');
    }

    const image = await this.prisma.fieldImage.create({
      data: {
        tenantId,
        filename: file.originalname.slice(0, 200),
        contentType,
        inspectionReportId: reportId,
      },
    });
    try {
      await this.storage.put(this.ref(report, image.id), file.buffer);
    } catch (error) {
      await this.prisma.fieldImage.delete({ where: { id: image.id } });
      throw error;
    }
    await recordAudit(this.prisma, {
      action: 'CREATE',
      entity: 'FieldImage',
      entityId: image.id,
      tenantId,
      userId: userId ?? null,
      reason: 'Added picture',
      inspectionReportId: reportId,
    });
    return { id: image.id, filename: image.filename };
  }

  async remove(
    tenantId: string,
    reportId: string,
    imageId: string,
    userId?: string,
  ) {
    const report = await this.openReport(tenantId, reportId);
    const image = await this.prisma.fieldImage.findFirst({
      where: { id: imageId, inspectionReportId: reportId, tenantId },
    });
    if (!image) throw new NotFoundException('Picture not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.fieldImage.delete({ where: { id: imageId } });
      await recordAudit(tx, {
        action: 'DELETE',
        entity: 'FieldImage',
        entityId: imageId,
        tenantId,
        userId: userId ?? null,
        reason: 'Removed picture',
        inspectionReportId: reportId,
      });
    });
    await this.storage.delete(this.ref(report, imageId)).catch(() => undefined);
    return { id: imageId };
  }

  /** The bytes of the pictures with these ids on this report (ids from elsewhere are ignored). */
  async load(
    tenantId: string,
    reportId: string,
    ids: string[],
  ): Promise<Map<string, { bytes: Buffer; contentType: string }>> {
    const out = new Map<string, { bytes: Buffer; contentType: string }>();
    if (ids.length === 0) return out;
    const report = await this.prisma.inspectionReport.findFirst({
      where: { id: reportId, tenantId },
      select: { id: true, tenantId: true, customerId: true },
    });
    if (!report) return out;
    const rows = await this.prisma.fieldImage.findMany({
      where: { id: { in: ids }, inspectionReportId: reportId, tenantId },
    });
    for (const row of rows) {
      const bytes = await this.storage.get(this.ref(report, row.id));
      if (bytes) out.set(row.id, { bytes, contentType: row.contentType });
    }
    return out;
  }

  private ref(
    report: { id: string; tenantId: string; customerId: string | null },
    imageId: string,
  ): StorageObjectRef {
    return {
      tenantId: report.tenantId,
      customerId: report.customerId,
      reportId: report.id,
      attachmentId: imageId,
    };
  }

  private async openReport(tenantId: string, reportId: string) {
    const report = await this.prisma.inspectionReport.findFirst({
      where: { id: reportId, tenantId },
      select: {
        id: true,
        tenantId: true,
        customerId: true,
        status: true,
      },
    });
    if (!report) {
      throw new NotFoundException(`InspectionReport ${reportId} not found`);
    }
    if (
      report.status === InspectionReportStatus.APPROVED ||
      report.status === InspectionReportStatus.CLOSED
    ) {
      throw new BadRequestException(
        'Cannot change pictures: Inspection Report is locked.',
      );
    }
    return report;
  }
}
