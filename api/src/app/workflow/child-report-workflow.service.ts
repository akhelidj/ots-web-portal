import { recordAudit } from '../common/audit';
import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { ChildReportStatus, UserRole, ChildReport } from '@prisma/client';
import {
  CHILD_REPORT_TRANSITIONS,
  isReasonRequiredForChild,
} from '../common/machines/report.machine';
import { RevisionService } from '../revision/revision.service';
import {
  pipeStatesAllowing,
  pipeStatusAfter,
} from '../common/machines/pipe-approval.machine';

@Injectable()
export class ChildReportWorkflowService {
  constructor(
    private prisma: PrismaService,
    private revisionService: RevisionService,
  ) {}

  async getAvailableTransitions(
    user: { tenantId: string; role: UserRole },
    reportId: string,
  ): Promise<ChildReportStatus[]> {
    // Child Report tenant check is derived from Parent
    const report = await this.prisma.childReport.findFirst({
      where: {
        id: reportId,
        inspectionReport: {
          tenantId: user.tenantId,
        },
      },
      select: { status: true },
    });

    if (!report) {
      throw new NotFoundException('Child Report not found');
    }

    if (user.role === UserRole.CUSTOMER) {
      return [];
    }

    const currentStatus = report.status;
    const allowedTransitions =
      CHILD_REPORT_TRANSITIONS[user.role]?.[currentStatus] || [];
    return allowedTransitions;
  }

  async transition(
    user: { id: string; tenantId: string; role: UserRole },
    reportId: string,
    toStatus: ChildReportStatus,
    version: number,
    reason?: string,
  ): Promise<ChildReport> {
    if (typeof version !== 'number') {
      throw new BadRequestException('version is required');
    }

    // 1. Validate Tenant & Existence via Parent - 9) Tenant Query Hygiene
    const report = await this.prisma.childReport.findFirst({
      where: {
        id: reportId,
        inspectionReport: {
          tenantId: user.tenantId,
        },
      },
      include: {
        inspectionReport: {
          select: { tenantId: true },
        },
        serialNumbers: {
          include: {
            serialNumber: true,
          },
        },
      },
    });

    if (!report) {
      throw new NotFoundException('Child Report not found');
    }

    // 2. Validate Role & Matrix
    if (user.role === UserRole.CUSTOMER) {
      throw new ForbiddenException('Customers cannot perform transitions');
    }

    if (report.version !== version) {
      throw new ConflictException(
        `Version mismatch. Expected ${report.version}, got ${version}`,
      );
    }

    const currentStatus = report.status;
    const allowedTransitions =
      CHILD_REPORT_TRANSITIONS[user.role]?.[currentStatus] || [];

    if (!allowedTransitions.includes(toStatus)) {
      // 2) HTTP Error Semantics - 403 for unauthorized
      throw new ForbiddenException(
        `Transition from ${currentStatus} to ${toStatus} is not allowed for role ${user.role}`,
      );
    }

    // 3. Validate Reason
    if (isReasonRequiredForChild(currentStatus, toStatus) && !reason) {
      throw new BadRequestException('Reason is required for this transition');
    }

    // 4. Preconditions

    // 5. Governance / Logic

    const isFirstApproval = toStatus === ChildReportStatus.APPROVED; // We check count inside transaction
    const isReopen =
      currentStatus === ChildReportStatus.APPROVED &&
      toStatus === ChildReportStatus.IN_INSPECTION;

    // 6. Execute Transaction
    return await this.prisma.$transaction(async (tx) => {
      // Update Entity
      const guarded = await tx.childReport.updateMany({
        where: { id: reportId, version },
        data: { status: toStatus, version: version + 1 },
      });
      if (guarded.count === 0) {
        throw new ConflictException(
          `Version mismatch. Expected ${report.version}, got ${version}`,
        );
      }
      const updatedReport = await tx.childReport.findUniqueOrThrow({
        where: { id: reportId },
      });

      if (isFirstApproval) {
        // Snapshot on first approval and on every reopen.

        await this.revisionService.createChildReportSnapshot(
          tx,
          reportId,
          reason || 'Initial approval',
          user.id,
          user.tenantId,
        );
      } else if (isReopen) {
        // Reopen (APPROVED -> IN_INSPECTION) always requires a reason — the
        // transition-guard above throws when it is absent — so this narrows
        // `reason` to non-null for the compiler without altering behavior.
        if (!reason) {
          throw new BadRequestException(
            'Reason is required for this transition',
          );
        }
        await this.revisionService.createChildReportSnapshot(
          tx,
          reportId,
          reason,
          user.id,
          user.tenantId,
        );

        // A reopened child is inspectable again: its approved serial rows return to
        // INSPECTED_DRAFT (after the snapshot, so the approved revision is untouched).
        await tx.childReportSerialNumber.updateMany({
          where: {
            childReportId: reportId,
            approvalStatus: { in: pipeStatesAllowing('REOPEN') },
          },
          data: { approvalStatus: pipeStatusAfter('REOPEN') },
        });
      }

      // Create Transition Log
      await tx.childReportTransitionLog.create({
        data: {
          childReportId: reportId,
          fromStatus: currentStatus,
          toStatus: toStatus,
          userId: user.id,
        },
      });

      // Create Audit Log
      await recordAudit(tx, {
        action: 'TRANSITION',
        entity: 'ChildReport',
        entityId: reportId,
        tenantId: user.tenantId, // 11) AuditLog Consistency
        userId: user.id,
        reason: reason,
        inspectionReportId: report.inspectionReportId,
      });

      return updatedReport;
    });
  }
}
