import {
  Injectable,
  Inject,
  Optional,
  Logger,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  BadRequestException,
  InternalServerErrorException,
  PreconditionFailedException,
} from '@nestjs/common';
import * as crypto from 'crypto';
import {
  ATTACHMENT_STORAGE,
  AttachmentStorage,
} from '../storage/attachment-storage.types';
import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  engineMap,
  ExportDefinition,
  ExportEntry,
  imageSlot,
  walkPath,
} from './export-engine';
import { PrismaService } from '../prisma/prisma.service';
import {
  Prisma,
  ReportSignature,
  UserRole,
  InspectionReportStatus,
  ChildReportStatus,
  ChildReportType,
  SerialDisposition,
} from '@prisma/client';
import { InspectionData, Snapshot } from '../common/inspection-data.types';
import { assembleSnapshotHeader } from '../common/snapshot-header';
import { resolveDisposition } from '../common/approval-gate';
import { embedSignatures, SignatureImage } from './signature-embed';
import { PdfConverterService } from './pdf-converter.service';
import { prepareWorkbookForPdf } from './pdf-page-setup';
import { resolveInspector } from '../inspection-reports/last-inspector';
import { pickApprovalLog } from './mappings/computed-token-helpers';
import {
  freezeSignatureForReport,
  INSPECTOR_SIGNATURE_SLOT,
} from '../signatures/freeze-signature';
import { SUPERVISOR_SIGNATURE_SLOT } from '../signatures/signature-slots';
import {
  currentFieldSignatures,
  SignatureDefinitionView,
  SignatureFieldSpec,
  signatureFieldsOf,
} from '../signatures/signature-fields';

/** When the report was last sent back from APPROVED or CLOSED, or null if it never was. */
function lastReopenedAt(
  logs: readonly {
    fromStatus: string | null;
    toStatus: string | null;
    timestamp: Date;
  }[],
): Date | null {
  const reopened = logs.filter(
    (l) =>
      l.toStatus === 'IN_INSPECTION' &&
      (l.fromStatus === 'APPROVED' || l.fromStatus === 'CLOSED'),
  );
  return reopened.length > 0
    ? (reopened[reopened.length - 1]?.timestamp ?? null)
    : null;
}

@Injectable()
export class ExportService {
  private readonly logger = new Logger(ExportService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ATTACHMENT_STORAGE)
    private readonly storage: AttachmentStorage,
    // Optional so the xlsx-only constructions in tests keep working; PDF needs it.
    @Optional() private readonly pdfConverter?: PdfConverterService,
  ) {}

  async exportInspectionReport(
    user: { tenantId: string; role: UserRole; customerId?: string | null },
    reportId: string,
    requestedRevision?: number,
    format: 'pdf' | 'xlsx' = 'xlsx',
  ): Promise<{ buffer: Buffer; filename: string; mimetype: string }> {
    // 1. Fetch Report & Validate Approval
    const report = await this.prisma.inspectionReport.findUnique({
      where: { id: reportId },
      include: {
        customer: { select: { name: true } },
        childReports: {
          include: {
            serialNumbers: {
              include: { serialNumber: true },
              orderBy: { serialNumber: { serial: 'asc' } },
            },
          },
        },
      },
    });

    if (!report) {
      throw new NotFoundException('Inspection report not found');
    }
    if (report.tenantId !== user.tenantId) {
      throw new ForbiddenException('Access denied');
    }
    if (
      user.role === UserRole.CUSTOMER &&
      report.customerId !== user.customerId
    ) {
      throw new ForbiddenException(
        'Access denied: report does not belong to customer',
      );
    }

    const isParentApproved =
      report.status === InspectionReportStatus.APPROVED ||
      report.status === InspectionReportStatus.CLOSED;

    const childReport = report.childReports.find(
      (cr) => cr.type === ChildReportType.REWORK,
    );
    const isChildApproved =
      !!childReport &&
      (childReport.status === ChildReportStatus.APPROVED ||
        childReport.status === ChildReportStatus.CLOSED);

    // A customer gets approved work only. Staff can download at any stage: what is not
    // approved yet is marked DRAFT and carries no sign-off it has not received.
    const isCustomer = user.role === UserRole.CUSTOMER;
    if (isCustomer && !isParentApproved && !isChildApproved) {
      throw new ForbiddenException(
        `Export is only allowed when either the Parent or Child report is ${InspectionReportStatus.APPROVED} or ${InspectionReportStatus.CLOSED}`,
      );
    }
    const includeParent = !isCustomer || isParentApproved;
    const includeChild = isCustomer ? isChildApproved : !!childReport;

    // 2. Resolve Revision
    let revisionNumber = requestedRevision;
    if (revisionNumber === undefined) {
      revisionNumber = report.revisionNumber;
    }

    let snapshot: Snapshot;
    // A persisted revision is exported "as of" when it was taken; the live build is now.
    let asOf: Date | undefined;

    // The default export (no revision asked for) is the report AS THE APP SHOWS IT NOW —
    // built from live data — so what is exported can never lag behind what the user sees
    // (inspector, serials, header, signatures). A snapshot is used only when a specific
    // historical revision is requested.
    // An older revision is history, not a draft of the current report.
    const isDraft =
      !isParentApproved && revisionNumber === report.revisionNumber;
    if (requestedRevision === undefined || revisionNumber === 0) {
      // Build an equivalent snapshot on-the-fly from live data so export still works.
      const liveReport = await this.prisma.inspectionReport.findUnique({
        where: { id: reportId },
        include: {
          serialNumbers: { orderBy: { serial: 'asc' } },
          childReports: {
            orderBy: { reportNumber: 'asc' },
            select: { id: true, reportNumber: true, status: true },
          },
          transitionLogs: { orderBy: { timestamp: 'asc' } },
        },
      });
      if (!liveReport) {
        throw new NotFoundException('Inspection report not found');
      }
      snapshot = {
        // Same header assembler as the revision snapshot, so live and snapshot exports agree.
        header: assembleSnapshotHeader(liveReport),
        template: {
          key: liveReport.templateKey,
          version: liveReport.templateVersion,
          hash: liveReport.templateHash,
          versionId: liveReport.templateVersionId,
        },
        serialNumbers: liveReport.serialNumbers.map((sn) => {
          return {
            id: sn.id,
            serial: sn.serial,
            inspectionData: sn.inspectionData as InspectionData,
            // Re-derived below once the template definition is loaded (the shared
            // resolver needs disposition.source). Both this live rev-0 build and any
            // historical persisted snapshot are normalized in the same pass, so both
            // resolve disposition identically to the gate.
            disposition: null,
            updatedAt: sn.updatedAt,
          };
        }),
        childReports: liveReport.childReports,
        transitionLogs: liveReport.transitionLogs,
      } satisfies Snapshot;
    } else {
      const revision = await this.prisma.inspectionReportRevision.findUnique({
        where: {
          inspectionReportId_revisionNumber: {
            inspectionReportId: reportId,
            revisionNumber: revisionNumber,
          },
        },
      });

      if (!revision) {
        throw new NotFoundException(`Revision ${revisionNumber} not found`);
      }

      asOf = revision.revisedAt;
      snapshot = revision.snapshotJson as unknown as Snapshot;
      if (!snapshot) {
        throw new InternalServerErrorException('Snapshot data is missing');
      }
    }

    // Inject User Data into Snapshot for the export mappers to compute "Inspected By" and "Approved By"
    const transitionUserIds = (snapshot.transitionLogs || [])
      .map((l) => l.userId)
      .filter((id): id is string => Boolean(id));
    if (transitionUserIds.length > 0) {
      const users = await this.prisma.user.findMany({
        where: { id: { in: transitionUserIds } },
        select: { id: true, name: true, email: true },
      });
      snapshot.users = users;
    }

    const liveTransitionLogs =
      await this.prisma.inspectionReportTransitionLog.findMany({
        where: { inspectionReportId: reportId },
        orderBy: { timestamp: 'asc' },
        select: {
          userId: true,
          fromStatus: true,
          toStatus: true,
          timestamp: true,
        },
      });

    // A draft names no approver from a batch: a partly approved or reopened report is not
    // signed off.
    const latestApprovedBatch = isDraft
      ? null
      : await this.prisma.inspectionApprovalBatch.findFirst({
          where: {
            inspectionReportId: reportId,
            status: 'APPROVED',
            reviewedByUserId: { not: null },
          },
          orderBy: { reviewedAt: 'desc' },
          select: { reviewedByUserId: true },
        });

    // Inspector = whoever last acted on the inspection (see resolveInspector); a report
    // with no recorded inspection action falls back to who first started it.
    const inspector = await resolveInspector(
      this.prisma,
      report.tenantId,
      reportId,
      asOf,
    );

    const userIds = new Set<string>();
    for (const log of liveTransitionLogs) {
      if (log.userId) {
        userIds.add(log.userId);
      }
    }
    if (latestApprovedBatch?.reviewedByUserId) {
      userIds.add(latestApprovedBatch.reviewedByUserId);
    }

    let usersById = new Map<string, { name: string | null; email: string }>();
    if (userIds.size > 0) {
      const users = await this.prisma.user.findMany({
        where: { id: { in: Array.from(userIds) } },
        select: { id: true, name: true, email: true },
      });
      usersById = new Map(
        users.map((u) => [u.id, { name: u.name, email: u.email }]),
      );
    }

    const latestApproveLog = pickApprovalLog(liveTransitionLogs);

    const inspectedByName = inspector.name || 'N/A';

    let approvedByName = 'N/A';
    if (latestApproveLog?.userId) {
      approvedByName =
        usersById.get(latestApproveLog.userId)?.name ||
        usersById.get(latestApproveLog.userId)?.email ||
        'N/A';
    } else if (latestApprovedBatch?.reviewedByUserId) {
      approvedByName =
        usersById.get(latestApprovedBatch.reviewedByUserId)?.name ||
        usersById.get(latestApprovedBatch.reviewedByUserId)?.email ||
        'N/A';
    }

    snapshot.header = snapshot.header || ({} as Snapshot['header']);
    snapshot.header.inspectedByName = inspectedByName;
    snapshot.header.approvedByName = approvedByName;
    const inspectorSignature = await this.prisma.reportSignature.findFirst({
      where: {
        tenantId: user.tenantId,
        inspectionReportId: reportId,
        slot: INSPECTOR_SIGNATURE_SLOT,
      },
      orderBy: { signedAt: 'desc' },
      select: { signedAt: true },
    });
    // A reopened report that is not approved again has not been signed this round: drop the
    // inspector's earlier signature and date.
    const reopenedAt = isDraft ? lastReopenedAt(liveTransitionLogs) : null;
    const inspectorSigned =
      !reopenedAt ||
      (!!inspectorSignature && inspectorSignature.signedAt > reopenedAt);
    if (reopenedAt) {
      snapshot.transitionLogs = (snapshot.transitionLogs ?? []).filter(
        (l) => !!l.timestamp && new Date(l.timestamp) >= reopenedAt,
      );
    }
    if (inspectorSignature && inspectorSigned) {
      snapshot.header.inspectorSignedAt =
        inspectorSignature.signedAt.toISOString();
    }

    // Inject Customer Data
    if (!snapshot.header.customerName) {
      snapshot.header.customerName = report.customer?.name || 'N/A';
    }

    // 4. Fetch Template Bytes and verify
    const template = await this.prisma.template.findUnique({
      where: {
        tenantId_templateKey_templateVersion: {
          tenantId: user.tenantId,
          templateKey: report.templateKey,
          templateVersion: report.templateVersion,
        },
      },
    });

    if (!template) {
      throw new InternalServerErrorException(
        'Template file could not be loaded',
      );
    }

    if (template.hash !== report.templateHash) {
      throw new InternalServerErrorException(
        'Template hash verification failed',
      );
    }

    // Fetch the workbook bytes from the storage abstraction by the row's stored
    // key (local disk or S3 per STORAGE_DRIVER), then re-verify: the fetched bytes
    // must hash to the template's recorded sha256. This preserves the original
    // integrity guarantee now that the bytes live outside Postgres — a corrupted
    // or wrong object surfaces as a server-side precondition, not a bad export.
    const templateBuffer = await this.storage.getTemplate(template.fileKey);
    if (!templateBuffer) {
      throw new InternalServerErrorException(
        'Template file could not be loaded',
      );
    }
    const fetchedHash = crypto
      .createHash('sha256')
      .update(templateBuffer)
      .digest('hex');
    if (fetchedHash !== template.hash) {
      throw new InternalServerErrorException(
        'Template hash verification failed',
      );
    }

    // The template's definition drives the export.
    const definition =
      (template.definitionJson as unknown as ExportDefinition | null) ?? null;

    // A missing definition is a server-side misconfiguration, not a bad request.
    if (!definition) {
      throw new PreconditionFailedException(
        `Template ${report.templateKey}@${report.templateVersion} has no export definition`,
      );
    }

    // Normalize each snapshot serial's disposition through the shared resolver, keyed on
    // this template's declared `disposition.source`. This is what makes the parent
    // REWORK-last sort correct for BOTH live rev-0 exports AND historical persisted
    // snapshots — the latter recorded `disposition: null` under the old phantom
    // `final.disposition` read but embed the full inspectionData, so the true value is
    // re-derivable at read time with zero migration. The Excel CELL value is unaffected
    // (it comes from the `{{emi}}` token → body.emiResult); only this sort key changes.
    const dispositionView = template.definitionJson as {
      disposition?: { source?: string[] };
    } | null;
    if (snapshot.serialNumbers) {
      for (const s of snapshot.serialNumbers) {
        s.disposition = resolveDisposition(s.inspectionData, dispositionView);
      }
    }

    // Only the CURRENT revision of an approved report adopts a missing approver signature or
    // is gated on a required one: an older revision may have been reopened before anyone
    // signed it, and must stay exportable with whatever was signed on it.
    const approvedNow =
      isParentApproved && revisionNumber === report.revisionNumber;
    const signatureImages = await this.loadSignatureImages(
      user.tenantId,
      reportId,
      snapshot,
      definition,
      {
        revisionNumber,
        adoptApprover: approvedNow,
        enforceRequired: approvedNow && isCustomer,
      },
    );
    if (!inspectorSigned) delete signatureImages[INSPECTOR_SIGNATURE_SLOT];
    const pictures = await this.loadFieldPictures(
      user.tenantId,
      reportId,
      snapshot,
      definition,
      includeChild && childReport
        ? childReport.serialNumbers.map((c) => c.inspectionData)
        : [],
    );
    Object.assign(signatureImages, pictures);

    const allFiles: { buffer: Buffer; filename: string }[] = [];
    const poStr =
      report.poNumber && report.poNumber.trim().length > 0
        ? report.poNumber.trim().replace(/\s+/g, '_').toUpperCase()
        : 'NOPO';
    const reportNum = report.reportNumber || 'UNKNOWN';
    // Revision 0 (never snapshotted) carries no suffix; reopened revisions keep `_<n>` so
    // their files stay distinguishable.
    const revSuffix = revisionNumber > 0 ? `_${revisionNumber}` : '';
    const parentDraft = isDraft ? '_DRAFT' : '';
    // A rework still in progress is a draft even when its parent is approved.
    const childIsDraft = !!childReport && !isChildApproved;
    const childDraft = childIsDraft ? '_DRAFT' : '';
    const baseParentFilename = `OTS_${poStr}_${reportNum}${revSuffix}${parentDraft}`;
    // The child's own number (parent + the rule's suffix). A rule with no suffix would give
    // the child the parent's bare number — fall back to `_<type>` so the files stay distinct.
    const childNum =
      childReport?.reportNumber && childReport.reportNumber !== reportNum
        ? childReport.reportNumber
        : `${reportNum}_${(childReport?.type ?? 'REWORK').toLowerCase()}`;
    const baseChildFilename = `OTS_${poStr}_${childNum}${revSuffix}${childDraft}`;

    if (includeParent) {
      const parentSerials = [...(snapshot.serialNumbers || [])];

      // Order Parent export deterministic: non-REWORK first, REWORK last, original ID/Sequence order preserved
      parentSerials.sort((a, b) => {
        const aDisp = (a.disposition || '').toUpperCase();
        const bDisp = (b.disposition || '').toUpperCase();
        const aIsRework = aDisp === SerialDisposition.REWORK ? 1 : 0;
        const bIsRework = bDisp === SerialDisposition.REWORK ? 1 : 0;

        if (aIsRework !== bIsRework) {
          return aIsRework - bIsRework;
        }

        return (a.serial || '').localeCompare(b.serial || '');
      });

      const parentFiles = await this.generateExcelFiles(
        templateBuffer,
        snapshot,
        parentSerials,
        baseParentFilename,
        definition,
        signatureImages,
      );
      allFiles.push(...parentFiles);
    }

    if (includeChild && childReport) {
      // Map child serials to the structure expected by applyMapping
      const childSerials = childReport.serialNumbers.map((crsn) => {
        const sn = crsn.serialNumber;
        return {
          id: sn.id,
          serial: sn.serial,
          inspectionData: crsn.inspectionData as InspectionData,
          disposition: crsn.disposition,
          updatedAt: sn.updatedAt,
        };
      });

      // The child carries its own number (parent number + the rework rule's suffix); the
      // sheet's {{reportNumber}} must show it, not the parent's bare number.
      const childSnapshot: Snapshot = {
        ...snapshot,
        header: {
          ...snapshot.header,
          reportNumber: childNum,
          // An unapproved rework sheet shows none of the parent's sign-off.
          ...(childIsDraft
            ? {
                approvedByName: 'N/A',
                inspectorSignedAt: undefined,
                fieldSignatures: undefined,
              }
            : {}),
        },
        ...(childIsDraft ? { transitionLogs: [] } : {}),
      };

      const childFiles = await this.generateExcelFiles(
        templateBuffer,
        childSnapshot,
        childSerials,
        baseChildFilename,
        definition,
        childIsDraft ? pictures : signatureImages,
      );
      allFiles.push(...childFiles);
    }

    if (allFiles.length === 0) {
      throw new InternalServerErrorException('No files generated for export');
    }

    // PDF: convert each finished workbook; the file set (single / zip of parts) is unchanged.
    if (format === 'pdf') {
      if (!this.pdfConverter) {
        throw new InternalServerErrorException(
          'PDF converter is not available',
        );
      }
      for (const f of allFiles) {
        f.buffer = await this.pdfConverter.xlsxToPdf(
          await this.prepareForPdf(f.buffer, f.filename),
          f.filename,
        );
        f.filename = f.filename.replace(/.xlsx$/i, '.pdf');
      }
    }

    // Uploaded files travel with the export: when the report has any, the download is always
    // a zip — the export file(s) at the root, the originals untouched under attachments/.
    const attachmentFiles = await this.loadAttachmentFiles(report);

    const single = allFiles[0];
    if (allFiles.length === 1 && single && attachmentFiles.length === 0) {
      return {
        buffer: single.buffer,
        filename: single.filename,
        mimetype:
          format === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    }

    // Zip multiple files (either chunks or parent+child combo)
    const zip = new JSZip();
    for (const f of allFiles) {
      zip.file(
        f.filename,
        f.buffer as unknown as Parameters<typeof zip.file>[1],
      );
    }
    for (const f of attachmentFiles) {
      zip.file(
        `attachments/${f.filename}`,
        f.buffer as unknown as Parameters<typeof zip.file>[1],
      );
    }
    const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
    return {
      buffer: zipBuffer as unknown as Buffer,
      filename: `OTS_${poStr}_${reportNum}${revSuffix}${
        allFiles.some((f) => f.filename.includes('_DRAFT')) ? '_DRAFT' : ''
      }.zip`,
      mimetype: 'application/zip',
    };
  }

  /**
   * The blank template workbook (tokens intact) the report is pinned to. Same access rules
   * as the export itself — tenant match, and a customer only for their own reports — but no
   * approval/signature gate: the file carries no report data.
   */
  async getReportTemplateFile(
    user: { tenantId: string; role: UserRole; customerId?: string | null },
    reportId: string,
  ): Promise<{ buffer: Buffer; filename: string; mimetype: string }> {
    const report = await this.prisma.inspectionReport.findUnique({
      where: { id: reportId },
      select: {
        tenantId: true,
        customerId: true,
        templateKey: true,
        templateVersion: true,
      },
    });
    if (!report) throw new NotFoundException('Inspection report not found');
    if (report.tenantId !== user.tenantId) {
      throw new ForbiddenException('Access denied');
    }
    if (
      user.role === UserRole.CUSTOMER &&
      report.customerId !== user.customerId
    ) {
      throw new ForbiddenException(
        'Access denied: report does not belong to customer',
      );
    }

    const template = await this.prisma.template.findUnique({
      where: {
        tenantId_templateKey_templateVersion: {
          tenantId: user.tenantId,
          templateKey: report.templateKey,
          templateVersion: report.templateVersion,
        },
      },
      select: { fileKey: true },
    });
    const buffer = template
      ? await this.storage.getTemplate(template.fileKey)
      : null;
    if (!buffer) {
      throw new InternalServerErrorException(
        'Template file could not be loaded',
      );
    }
    return {
      buffer,
      filename: `${report.templateKey}_v${report.templateVersion}_template.xlsx`,
      mimetype:
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    };
  }

  /**
   * The report's uploaded files, read from storage under their original names (de-duplicated
   * and stripped of path separators so a name can never escape the attachments/ folder).
   * A file whose bytes are missing from storage is skipped with a warning rather than
   * failing the whole export.
   */
  private async loadAttachmentFiles(report: {
    id: string;
    tenantId: string;
    customerId: string | null;
  }): Promise<{ buffer: Buffer; filename: string }[]> {
    const rows = await this.prisma.attachment.findMany({
      where: { inspectionReportId: report.id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, filename: true },
    });

    const files: { buffer: Buffer; filename: string }[] = [];
    const taken = new Set<string>();
    for (const row of rows) {
      const buffer = await this.storage.get({
        tenantId: report.tenantId,
        customerId: report.customerId,
        reportId: report.id,
        attachmentId: row.id,
      });
      if (!buffer) {
        this.logger.warn(
          `Report ${report.id}: attachment ${row.id} (${row.filename}) is missing from storage; left out of the export.`,
        );
        continue;
      }

      const safe =
        row.filename.replace(/[\\/]+/g, '_').trim() || `attachment-${row.id}`;
      let name = safe;
      for (let n = 2; taken.has(name.toLowerCase()); n++) {
        const dot = safe.lastIndexOf('.');
        name =
          dot > 0
            ? `${safe.slice(0, dot)} (${n})${safe.slice(dot)}`
            : `${safe} (${n})`;
      }
      taken.add(name.toLowerCase());
      files.push({ buffer, filename: name });
    }
    return files;
  }

  /** PDF-only page normalisation; a failure falls back to the unmodified workbook. */
  private async prepareForPdf(xlsx: Buffer, filename: string): Promise<Buffer> {
    try {
      return await prepareWorkbookForPdf(xlsx);
    } catch (err) {
      this.logger.warn(
        `PDF page preparation failed for ${filename}; converting as-is: ${(err as Error).message}`,
      );
      return xlsx;
    }
  }

  private async generateExcelFiles(
    templateBuffer: Buffer,
    snapshot: Snapshot,
    serialNumbers: Snapshot['serialNumbers'],
    baseFilename: string,
    definition: ExportDefinition,
    signatureImages: Record<string, SignatureImage> = {},
  ): Promise<{ buffer: Buffer; filename: string }[]> {
    const files: { buffer: Buffer; filename: string }[] = [];
    const N = serialNumbers.length;

    // Flat template: one header-only file, no chunking.
    if (!definition.regions || definition.regions.length === 0) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(
        templateBuffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
      );
      try {
        await this.applyMapping(
          workbook,
          snapshot,
          serialNumbers,
          definition,
          signatureImages,
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : undefined;
        throw new BadRequestException(
          message || 'Error applying template mapping',
        );
      }
      const outBuffer = await workbook.xlsx.writeBuffer();
      files.push({
        buffer: Buffer.from(outBuffer),
        filename: `${baseFilename}.xlsx`,
      });
      return files;
    }

    // One-serial-per-file region: each serial gets its own workbook. A lone serial keeps the
    // plain base name; with several, each file is suffixed `_<SERIAL>` (sanitised, and
    // de-duplicated if two serials collapse to the same string).
    if (definition.regions?.[0]?.singleSerial && N > 0) {
      const used = new Set<string>();
      for (const sn of serialNumbers) {
        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(
          templateBuffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
        );
        try {
          await this.applyMapping(
            workbook,
            snapshot,
            [sn],
            definition,
            signatureImages,
          );
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : undefined;
          throw new BadRequestException(
            `Error for serial ${sn.serial}: ${message || 'Error applying template mapping'}`,
          );
        }
        const outBuffer = await workbook.xlsx.writeBuffer();
        let name = baseFilename;
        if (N > 1) {
          const safe =
            String(sn.serial ?? '')
              .replace(/[\\/:*?"<>|\s]+/g, '_')
              .replace(/^_+|_+$/g, '') || 'SERIAL';
          let candidate = safe;
          for (let i = 2; used.has(candidate.toLowerCase()); i++) {
            candidate = `${safe}_${i}`;
          }
          used.add(candidate.toLowerCase());
          name = `${baseFilename}_${candidate}`;
        }
        files.push({
          buffer: Buffer.from(outBuffer),
          filename: `${name}.xlsx`,
        });
      }
      return files;
    }

    // Chunk size comes from the definition's (single) region. A null region
    // chunkSize means "never split".
    const chunkSize =
      definition.regions?.[0]?.chunkSize ?? Number.POSITIVE_INFINITY;

    // No serials yet (a report that has just started): one sheet with the header alone.
    if (N <= chunkSize) {
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(
        templateBuffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
      );

      try {
        await this.applyMapping(
          workbook,
          snapshot,
          serialNumbers,
          definition,
          signatureImages,
        );
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : undefined;
        throw new BadRequestException(
          message || 'Error applying template mapping',
        );
      }

      const outBuffer = await workbook.xlsx.writeBuffer();
      files.push({
        buffer: Buffer.from(outBuffer),
        filename: `${baseFilename}.xlsx`,
      });
    } else {
      const chunks = Math.ceil(N / chunkSize);
      for (let k = 1; k <= chunks; k++) {
        const startIndex = (k - 1) * chunkSize;
        const endIndex = startIndex + chunkSize;
        const chunkSerials = serialNumbers.slice(startIndex, endIndex);

        const workbook = new ExcelJS.Workbook();
        await workbook.xlsx.load(
          templateBuffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
        );

        try {
          await this.applyMapping(
            workbook,
            snapshot,
            chunkSerials,
            definition,
            signatureImages,
          );
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : undefined;
          throw new BadRequestException(
            `Error in part ${k}: ${message || 'Error applying template mapping'}`,
          );
        }

        const partBuffer = await workbook.xlsx.writeBuffer();
        files.push({
          buffer: Buffer.from(partBuffer),
          filename: `${baseFilename}_part${k}of${chunks}.xlsx`,
        });
      }
    }
    return files;
  }

  private async applyMapping(
    workbook: ExcelJS.Workbook,
    snapshot: Snapshot,
    chunk: Snapshot['serialNumbers'],
    definition: ExportDefinition,
    signatureImages: Record<string, SignatureImage> = {},
  ): Promise<void> {
    await engineMap(definition, workbook, snapshot, chunk);
    // After the engine: row expansion has settled, so marker cells are at their final
    // address. Also clears the marker when no image exists.
    embedSignatures(workbook, signatureImages);
  }

  /**
   * The signature images this report's template asks for. Only touches storage when the
   * definition actually binds the `inspectorSignature` role (legacy/seed templates don't).
   *
   * Source of truth, in order: the pointer embedded in the revision snapshot (the one in
   * force when THAT revision was made), then the latest pointer frozen on the report (the
   * live rev-0 build carries none). Neither → no image; the cell is left blank and the
   * gap is logged rather than failing a legitimate export of a legacy report.
   */
  private async loadSignatureImages(
    tenantId: string,
    reportId: string,
    snapshot: Snapshot,
    definition: ExportDefinition,
    opts: {
      revisionNumber: number;
      adoptApprover: boolean;
      enforceRequired: boolean;
    },
  ): Promise<Record<string, SignatureImage>> {
    const images: Record<string, SignatureImage> = {};
    const inspector = await this.loadRoleSignature(
      INSPECTOR_SIGNATURE_SLOT,
      tenantId,
      reportId,
      snapshot,
      definition,
    );
    if (inspector) images[INSPECTOR_SIGNATURE_SLOT] = inspector;
    // The approver's signature, frozen at approval and tagged with the revision it was
    // applied on — so an export of that revision shows the supervisor who approved IT.
    const supervisor = await this.loadRoleSignature(
      SUPERVISOR_SIGNATURE_SLOT,
      tenantId,
      reportId,
      snapshot,
      definition,
      opts.revisionNumber,
    );
    if (supervisor) images[SUPERVISOR_SIGNATURE_SLOT] = supervisor;
    Object.assign(
      images,
      await this.loadFieldSignatures(
        tenantId,
        reportId,
        snapshot,
        definition,
        opts,
      ),
    );
    return images;
  }

  /**
   * The pictures typed into the template's `image` fields: the ids the report holds in those
   * fields (header and serials), read from the snapshot being exported. An id the report does
   * not own, or whose file is gone, is simply left out and its cell stays blank.
   */
  private async loadFieldPictures(
    tenantId: string,
    reportId: string,
    snapshot: Snapshot,
    definition: ExportDefinition,
    /** Inspection data of the child report's serials, exported alongside the parent. */
    childSerialData: unknown[] = [],
  ): Promise<Record<string, SignatureImage>> {
    const entries: ExportEntry[] = [
      ...definition.export.global,
      ...Object.values(definition.export.regions).flat(),
    ].filter((e) => e.image && e.field);
    if (entries.length === 0) return {};

    const ids = new Set<string>();
    for (const e of entries) {
      const fromHeader = walkPath(snapshot.header, e.field as string);
      if (typeof fromHeader === 'string' && fromHeader) ids.add(fromHeader);
      for (const sn of snapshot.serialNumbers ?? []) {
        const v = walkPath(sn.inspectionData, e.field as string);
        if (typeof v === 'string' && v) ids.add(v);
      }
      for (const data of childSerialData) {
        const v = walkPath(data, e.field as string);
        if (typeof v === 'string' && v) ids.add(v);
      }
    }
    if (ids.size === 0) return {};

    const report = await this.prisma.inspectionReport.findFirst({
      where: { id: reportId, tenantId },
      select: { id: true, customerId: true },
    });
    if (!report) return {};
    const rows = await this.prisma.fieldImage.findMany({
      where: { id: { in: [...ids] }, inspectionReportId: reportId, tenantId },
    });
    const out: Record<string, SignatureImage> = {};
    for (const row of rows) {
      const bytes = await this.storage.get({
        tenantId,
        customerId: report.customerId,
        reportId,
        attachmentId: row.id,
      });
      if (!bytes) continue;
      out[imageSlot(row.id)] = {
        bytes,
        photo: true,
        format: row.contentType === 'image/jpeg' ? 'jpeg' : 'png',
      };
    }
    return out;
  }

  /** Freeze the report's approver's current account signature into `slot`; null if none. */
  private async freezeApproverSignature(
    tenantId: string,
    reportId: string,
    slot: string,
    revisionNumber: number,
  ): Promise<ReportSignature | null> {
    const approval = await this.prisma.inspectionReportTransitionLog.findFirst({
      where: {
        inspectionReportId: reportId,
        toStatus: InspectionReportStatus.APPROVED,
        userId: { not: null },
      },
      orderBy: { timestamp: 'desc' },
      select: { userId: true },
    });
    if (!approval?.userId) return null;
    const frozen = await freezeSignatureForReport(
      this.prisma as unknown as Prisma.TransactionClient,
      {
        tenantId,
        inspectionReportId: reportId,
        slot,
        userId: approval.userId,
        revisionNumber,
      },
    );
    if (!frozen) return null;
    return this.prisma.reportSignature.findFirst({
      where: { tenantId, inspectionReportId: reportId, slot, revisionNumber },
      orderBy: { signedAt: 'desc' },
    });
  }

  /**
   * The pictures for the template's `signature` fields (customer / supervisor), taken from
   * the rows current for the exported revision, with each signer's name and date put in the
   * snapshot header for their own cells. An unsigned field is left blank. Only a required
   * (legacy supervisor) signature missing from a customer's export is refused, with a
   * structured 409 listing it.
   */
  private async loadFieldSignatures(
    tenantId: string,
    reportId: string,
    snapshot: Snapshot,
    definition: ExportDefinition,
    opts: {
      revisionNumber: number;
      adoptApprover: boolean;
      enforceRequired: boolean;
    },
  ): Promise<Record<string, SignatureImage>> {
    const specs = signatureFieldsOf(
      definition as unknown as SignatureDefinitionView,
    );
    if (specs.length === 0) return {};

    const current = (
      await currentFieldSignatures(this.prisma, {
        tenantId,
        reports: [{ id: reportId, revisionNumber: opts.revisionNumber }],
      })
    ).get(reportId);

    const images: Record<string, SignatureImage> = {};
    const missing: SignatureFieldSpec[] = [];
    for (const spec of specs) {
      let row = current?.get(spec.slot);
      // A SUPERVISOR field is applied at approval, but an approver who had no signature
      // then (an optional field lets the approval through) leaves it blank for good. Their
      // signature must reach the export whenever they have one, so a current approved
      // revision still missing it adopts the approver's account signature NOW and keeps
      // it (frozen), so later re-registrations cannot change what this revision exports.
      if (!row && spec.signer === 'SUPERVISOR' && opts.adoptApprover) {
        row =
          (await this.freezeApproverSignature(
            tenantId,
            reportId,
            spec.slot,
            opts.revisionNumber,
          )) ?? undefined;
      }
      const bytes = row
        ? await this.storage.getSignature(row.storageKey)
        : null;
      if (bytes && row) {
        images[spec.slot] = { bytes };
        snapshot.header.fieldSignatures = {
          ...snapshot.header.fieldSignatures,
          [spec.slot]: {
            name: row.signerName ?? (await this.userName(row.signedById)),
            signedAt: row.signedAt.toISOString(),
          },
        };
        continue;
      }
      if (row) {
        this.logger.warn(
          `Report ${reportId}: signature object ${row.storageKey} for ${spec.slot} is missing from storage.`,
        );
      }
      if (spec.required) missing.push(spec);
    }

    if (opts.enforceRequired && missing.length > 0) {
      throw new ConflictException({
        code: 'SIGNATURE_PENDING',
        message: `Export is blocked until the report is signed: ${missing
          .map((m) => `${m.label} (${m.signer.toLowerCase()})`)
          .join(', ')}.`,
        pending: missing.map((m) => ({
          key: m.key,
          label: m.label,
          signer: m.signer,
        })),
      });
    }
    return images;
  }

  private async userName(userId: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    return user?.name || user?.email || '';
  }

  /**
   * A system role's frozen signature picture (`inspectorSignature` / `supervisorSignature`).
   * Only touches storage when the definition actually binds that role (legacy/seed
   * templates don't).
   *
   * Pointer, in order: the one tagged with `revisionNumber` (when given — the approver of
   * THAT revision), the one embedded in the revision snapshot, then the latest frozen on
   * the report.
   */
  private async loadRoleSignature(
    slot: string,
    tenantId: string,
    reportId: string,
    snapshot: Snapshot,
    definition: ExportDefinition,
    revisionNumber?: number,
  ): Promise<SignatureImage | null> {
    const wanted = (definition.export?.global ?? []).some(
      (e) => e.computed === slot,
    );
    if (!wanted) return null;

    const tagged =
      revisionNumber === undefined
        ? null
        : await this.prisma.reportSignature.findFirst({
            where: {
              tenantId,
              inspectionReportId: reportId,
              slot,
              revisionNumber,
            },
            orderBy: { signedAt: 'desc' },
          });
    // A role tagged with a revision (the approver) belongs to THAT revision only: a report
    // reopened and not yet re-approved has no approver signature, and must not print the
    // previous round's.
    if (revisionNumber !== undefined && !tagged) return null;
    const pointer =
      tagged ??
      snapshot.signatures?.[slot] ??
      (await this.prisma.reportSignature.findFirst({
        where: { tenantId, inspectionReportId: reportId, slot },
        orderBy: { signedAt: 'desc' },
      }));
    if (!pointer) {
      this.logger.warn(
        `Report ${reportId}: no frozen ${slot}; exporting without one.`,
      );
      return null;
    }
    const bytes = await this.storage.getSignature(pointer.storageKey);
    if (!bytes) {
      this.logger.warn(
        `Report ${reportId}: signature object ${pointer.storageKey} is missing from storage.`,
      );
      return null;
    }
    return { bytes };
  }
}
