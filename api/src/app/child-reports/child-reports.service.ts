import {
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ReworkRulesInterpreter } from './rework-rules.interpreter';
import {
  ChildReportStatus,
  ChildReportType,
  SerialDisposition,
  Prisma,
} from '@prisma/client';
import { InspectionData } from '../common/inspection-data.types';
import { resolveDisposition } from '../common/approval-gate';
import { nextPipeStatus } from '../common/machines/pipe-approval.machine';
import { isChildInspectable } from '../common/machines/report.machine';

@Injectable()
export class ChildReportsService {
  constructor(
    private prisma: PrismaService,
    private reworkRulesInterpreter: ReworkRulesInterpreter,
  ) {}

  async syncReworkChildReport(tenantId: string, inspectionReportId: string) {
    const report = await this.prisma.inspectionReport.findFirst({
      where: { id: inspectionReportId, tenantId },
      include: {
        serialNumbers: true,
        childReports: {
          where: { type: ChildReportType.REWORK },
        },
      },
    });

    if (!report) {
      throw new NotFoundException('Inspection Report not found');
    }

    // The template's rework rules drive the child report. Same template lookup as the approval gate.
    const template = await this.prisma.template.findUnique({
      where: {
        tenantId_templateKey_templateVersion: {
          tenantId,
          templateKey: report.templateKey,
          templateVersion: report.templateVersion,
        },
      },
      select: { definitionJson: true },
    });
    const definition =
      (template?.definitionJson as unknown as { rules: unknown } | null) ??
      null;

    if (definition) {
      return this.reworkRulesInterpreter.syncFromRules(
        tenantId,
        inspectionReportId,
        definition.rules,
      );
    }

    // NULL arm — defensive precondition, not a user-facing validation error. Every ACTIVE
    // template is backfilled with definitionJson (the rework rules ride Template.definitionJson,
    // populated at cutover), so a report whose pinned template has no definition is a server
    // misconfiguration, not something an inspector can cause or fix. Mirrors the gate/export
    // 412 pattern rather than the VALIDATION_FAILED 400.
    throw new PreconditionFailedException(
      `Template ${report.templateKey}@${report.templateVersion} has no rework rules ` +
        `(definitionJson is null); rework sync requires a definition-bound template.`,
    );
  }

  private mapChildReportResponse(
    cr: Prisma.ChildReportGetPayload<{
      include: {
        serialNumbers: { include: { serialNumber: true } };
      };
    }> | null,
  ) {
    if (!cr) return cr;
    return {
      ...cr,
      serialNumbers: cr.serialNumbers
        ? [...cr.serialNumbers]
            // The order the pipes were written in on the report.
            .sort(
              (a, b) =>
                (a.serialNumber?.createdAt?.getTime() ?? 0) -
                  (b.serialNumber?.createdAt?.getTime() ?? 0) ||
                (a.serialNumber?.serial ?? '').localeCompare(
                  b.serialNumber?.serial ?? '',
                ),
            )
            .map((sn) => ({
              id: sn.serialNumberId,
              serial: sn.serialNumber?.serial || '',
              inspectionData: sn.inspectionData as InspectionData | null,
              disposition: sn.disposition,
              approvalStatus: sn.approvalStatus,
            }))
        : [],
    };
  }

  /**
   * `customerScope` is set for CUSTOMER callers: only child reports of a parent report
   * belonging to that customer are visible. Omitted for staff (tenant-wide).
   */
  async getChildReports(
    tenantId: string,
    inspectionReportId: string,
    customerScope?: string,
  ) {
    const reports = await this.prisma.childReport.findMany({
      where: {
        tenantId,
        inspectionReportId,
        ...(customerScope !== undefined && {
          inspectionReport: { customerId: customerScope },
        }),
      },
      include: {
        serialNumbers: {
          include: { serialNumber: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return reports.map((cr) => this.mapChildReportResponse(cr));
  }

  async getChildReportById(
    tenantId: string,
    id: string,
    customerScope?: string,
  ) {
    const cr = await this.prisma.childReport.findFirst({
      where: {
        id,
        tenantId,
        ...(customerScope !== undefined && {
          inspectionReport: { customerId: customerScope },
        }),
      },
      include: {
        serialNumbers: {
          include: { serialNumber: true },
        },
      },
    });
    if (!cr) throw new NotFoundException('Child Report not found');
    return this.mapChildReportResponse(cr);
  }

  /** Status history of one child report, newest first; a customer sees stages only, never who. */
  async getTransitions(
    tenantId: string,
    id: string,
    customerScope?: string,
    hideNames = false,
  ) {
    const child = await this.prisma.childReport.findFirst({
      where: {
        id,
        tenantId,
        ...(customerScope !== undefined && {
          inspectionReport: { customerId: customerScope },
        }),
      },
      select: { id: true, inspectionReportId: true },
    });
    if (!child) throw new NotFoundException('Child Report not found');

    const logs = await this.prisma.childReportTransitionLog.findMany({
      where: { childReportId: id },
      orderBy: { timestamp: 'desc' },
    });
    const ids = hideNames
      ? []
      : [...new Set(logs.map((l) => l.userId).filter((u): u is string => !!u))];
    const users = ids.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ids }, tenantId },
          select: { id: true, name: true, email: true },
        })
      : [];
    const names = new Map(users.map((u) => [u.id, u.name || u.email]));
    return logs.map((l) => ({
      id: l.id,
      childReportId: l.childReportId,
      inspectionReportId: child.inspectionReportId,
      fromStatus: l.fromStatus,
      toStatus: l.toStatus,
      timestamp: l.timestamp,
      userId: hideNames ? null : l.userId,
      userName: hideNames || !l.userId ? null : (names.get(l.userId) ?? null),
    }));
  }

  async updateChildReport(
    tenantId: string,
    id: string,
    payload: { status?: unknown; notes?: string },
    version: number,
  ) {
    if (version === undefined || version === null) {
      throw new BadRequestException('version is required');
    }

    // The status moves only through the workflow (POST :id/transition).
    if (payload.status !== undefined) {
      throw new BadRequestException(
        'The status cannot be edited. Use a transition.',
      );
    }

    const childToUpdate = await this.prisma.childReport.findFirst({
      where: { id, tenantId },
    });

    if (!childToUpdate) {
      throw new NotFoundException('Child Report not found');
    }

    try {
      const updated = await this.prisma.childReport.update({
        where: { id, tenantId, version },
        data: {
          notes: payload.notes !== undefined ? payload.notes : undefined,
          version: { increment: 1 },
        },
        include: {
          serialNumbers: {
            include: { serialNumber: true },
          },
        },
      });
      return this.mapChildReportResponse(updated);
    } catch (err: unknown) {
      if (
        err &&
        typeof err === 'object' &&
        'code' in err &&
        err.code === 'P2025'
      ) {
        throw new ConflictException(
          'Child Report was updated by another process or does not exist. Please refresh and try again.',
        );
      }
      throw err;
    }
  }

  async updateChildReportSerialNumber(
    tenantId: string,
    childReportId: string,
    serialNumberId: string,
    payload: {
      inspectionData?: InspectionData;
      disposition?: SerialDisposition;
    },
  ) {
    if (payload.disposition === SerialDisposition.REWORK) {
      throw new BadRequestException(
        'Child Report disposition cannot be REWORK.',
      );
    }

    const crsn = await this.prisma.childReportSerialNumber.findUnique({
      where: {
        childReportId_serialNumberId: { childReportId, serialNumberId },
      },
      include: {
        childReport: {
          include: {
            inspectionReport: {
              select: { templateKey: true, templateVersion: true },
            },
          },
        },
      },
    });

    if (!crsn || crsn.childReport.tenantId !== tenantId) {
      throw new NotFoundException(
        'Child Report Serial Number relation not found.',
      );
    }

    // Child workflow matrix: inspection data is only writable while the child is
    // IN_INSPECTION. DRAFT must first be started; PENDING_APPROVAL/APPROVED/CLOSED are locked.
    if (!isChildInspectable(crsn.childReport.status)) {
      throw new BadRequestException(
        `Child report is ${crsn.childReport.status}: serials can only be inspected while it is ${ChildReportStatus.IN_INSPECTION}.`,
      );
    }

    const dataToUpdate: Prisma.ChildReportSerialNumberUpdateInput = {
      inspectionData:
        payload.inspectionData !== undefined
          ? (payload.inspectionData as Prisma.InputJsonValue)
          : undefined,
    };

    if (payload.inspectionData) {
      // Resolve disposition through the shared definition-driven resolver — keyed on the
      // PARENT report's pinned template — so a child serial reads disposition from the
      // same declared source as the gate and the parent serial. A definition-less template
      // resolves to null (nothing to sync).
      const template = await this.prisma.template.findUnique({
        where: {
          tenantId_templateKey_templateVersion: {
            tenantId,
            templateKey: crsn.childReport.inspectionReport.templateKey,
            templateVersion: crsn.childReport.inspectionReport.templateVersion,
          },
        },
        select: { definitionJson: true },
      });
      const definition =
        (template?.definitionJson as {
          disposition?: { source?: string[] };
        } | null) ?? null;
      const disp = resolveDisposition(payload.inspectionData, definition);
      if (disp) {
        // Detect the enum value honestly in-service instead of casting an
        // arbitrary string into the column. Invalid values were previously
        // rejected by Prisma at query time; reject them here up front.
        if (
          !Object.values(SerialDisposition).includes(disp as SerialDisposition)
        ) {
          throw new BadRequestException(`Invalid disposition value: ${disp}`);
        }
        // Guard-gap fix: the top-level guard at the method head only
        // inspects payload.disposition, but the value actually persisted comes
        // from inspectionData.body.emiResult. Re-apply the SAME REWORK rejection
        // to the resolved value so REWORK cannot be smuggled in via emiResult.
        if ((disp as SerialDisposition) === SerialDisposition.REWORK) {
          throw new BadRequestException(
            'Child Report disposition cannot be REWORK.',
          );
        }
        dataToUpdate.disposition = disp as SerialDisposition;
      }
    }

    // Auto-transition to INSPECTED_DRAFT
    const savedStatus = nextPipeStatus(crsn.approvalStatus, 'SAVE');
    if (
      payload.inspectionData &&
      savedStatus &&
      savedStatus !== crsn.approvalStatus
    ) {
      dataToUpdate.approvalStatus = savedStatus;
    }

    await this.prisma.childReportSerialNumber.update({
      where: { id: crsn.id },
      data: dataToUpdate,
    });

    const result = await this.prisma.childReport.findUnique({
      where: { id: childReportId },
      include: {
        serialNumbers: {
          include: { serialNumber: true },
        },
      },
    });
    return this.mapChildReportResponse(result);
  }
}
