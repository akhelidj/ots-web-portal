/**
 * The steps of reviewing an approval batch, one function each, so that approving and
 * returning read as short lists. Every status they write comes from a machine.
 */
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import {
  InspectionApprovalBatch,
  InspectionApprovalBatchSerialNumber,
  InspectionReport,
  InspectionApprovalBatchStatus,
  Prisma,
} from '@prisma/client';
import {
  BATCH_INITIAL,
  BatchEvent,
  isBatchOpen,
  nextBatchStatus,
} from '../common/machines/batch.machine';
import {
  PIPE_APPROVED,
  PipeEvent,
  pipeCan,
  pipeStatesAllowing,
  pipeStatusAfter,
} from '../common/machines/pipe-approval.machine';
import {
  REPORT_APPROVED_BY_BATCHES,
  canReviewBatches,
  childStatusAfterBatch,
} from '../common/machines/report.machine';
import { RevisionService } from '../revision/revision.service';
import {
  applySupervisorSignatures,
  approvalSigningFor,
  assertApproverCanSign,
} from '../signatures/supervisor-signing';
import { ensureInspectorSignature } from './inspector-signature';

type Tx = Prisma.TransactionClient;

export type BatchWithPipes = InspectionApprovalBatch & {
  serialNumbers: InspectionApprovalBatchSerialNumber[];
};

/** What a reviewer sends: the versions they saw, and optionally some of the batch's pipes. */
export interface ReviewRequest {
  batchVersion: number;
  reportVersion: number;
  serialNumberIds?: string[];
}

/** Loads the batch and its report, and refuses a review that cannot happen now. */
export async function loadBatchForReview(
  tx: Tx,
  where: { tenantId: string; reportId: string; batchId: string },
  request: ReviewRequest,
  verb: 'approve' | 'return',
): Promise<{ batch: BatchWithPipes; report: InspectionReport }> {
  const { tenantId, reportId, batchId } = where;
  const batch = await tx.inspectionApprovalBatch.findFirst({
    where: { id: batchId, tenantId, inspectionReportId: reportId },
    include: { serialNumbers: true },
  });

  if (!batch) throw new NotFoundException('Batch not found');
  if (!isBatchOpen(batch.status)) {
    throw new BadRequestException(
      `Cannot ${verb} batch in status ${batch.status}`,
    );
  }
  if (batch.version !== request.batchVersion)
    throw new ConflictException(
      `Batch version mismatch. Expected ${batch.version}, got ${request.batchVersion}`,
    );

  const report = await tx.inspectionReport.findFirst({
    where: { id: reportId, tenantId },
  });

  if (!report) throw new NotFoundException('Report not found');
  if (!canReviewBatches(report.status)) {
    throw new BadRequestException(
      `A batch cannot be reviewed while the report is ${report.status}`,
    );
  }

  if (report.version !== request.reportVersion)
    throw new ConflictException(
      `Report version mismatch. Expected ${report.version}, got ${request.reportVersion}`,
    );

  return { batch, report };
}

/** The batch's pipes that still wait for a decision and were asked for. */
export async function pipesAwaitingDecision(
  tx: Tx,
  batch: BatchWithPipes,
  requested: string[] | undefined,
  event: PipeEvent,
): Promise<string[]> {
  const inBatch = batch.serialNumbers.map((m) => m.serialNumberId);
  const targets = requested || inBatch;

  for (const id of targets) {
    if (!inBatch.includes(id)) {
      throw new BadRequestException(
        `Serial number ${id} is not part of batch ${batch.id}`,
      );
    }
  }

  if (batch.childReportId) {
    const rows = await tx.childReportSerialNumber.findMany({
      where: {
        childReportId: batch.childReportId,
        serialNumberId: { in: targets },
      },
    });
    return rows
      .filter((sn) => pipeCan(sn.approvalStatus, event))
      .map((sn) => sn.serialNumberId);
  }

  const rows = await tx.serialNumber.findMany({
    where: { id: { in: targets } },
  });
  return rows
    .filter((sn) => pipeCan(sn.approvalStatus, event))
    .map((sn) => sn.id);
}

/** Moves the decided pipes, and the batch's own record of them, to their new state. */
export async function decidePipes(
  tx: Tx,
  batch: BatchWithPipes,
  ids: string[],
  event: 'APPROVE' | 'RETURN',
): Promise<void> {
  if (ids.length === 0) return;
  const approvalStatus = pipeStatusAfter(event);

  if (batch.childReportId) {
    await tx.childReportSerialNumber.updateMany({
      where: {
        childReportId: batch.childReportId,
        serialNumberId: { in: ids },
      },
      data: { approvalStatus },
    });
  } else {
    await tx.serialNumber.updateMany({
      where: { id: { in: ids } },
      data: { approvalStatus },
    });
  }

  await tx.inspectionApprovalBatchSerialNumber.updateMany({
    where: { inspectionApprovalBatchId: batch.id, serialNumberId: { in: ids } },
    data: { status: event === 'APPROVE' ? 'APPROVED' : 'RETURNED' },
  });
}

/** The batch's status once its pipes were decided: closed by the last decision. */
export async function statusAfterDecision(
  tx: Tx,
  batch: BatchWithPipes,
  event: BatchEvent,
): Promise<InspectionApprovalBatchStatus> {
  const inBatch = batch.serialNumbers.map((m) => m.serialNumberId);
  const waiting = batch.childReportId
    ? await tx.childReportSerialNumber.count({
        where: {
          childReportId: batch.childReportId,
          serialNumberId: { in: inBatch },
          approvalStatus: { in: pipeStatesAllowing('APPROVE') },
        },
      })
    : await tx.serialNumber.count({
        where: {
          id: { in: inBatch },
          approvalStatus: { in: pipeStatesAllowing('APPROVE') },
        },
      });

  return waiting === 0
    ? (nextBatchStatus(batch.status, event) ?? batch.status)
    : batch.status;
}

/**
 * A batch still awaiting review blocks approval. A returned batch is history: its returned
 * pipes were corrected and resubmitted in a later batch, and every pipe must be approved.
 */
export async function isParentComplete(
  tx: Tx,
  batch: BatchWithPipes,
  reportId: string,
): Promise<boolean> {
  if (batch.childReportId) return false;
  const unapproved = await tx.serialNumber.count({
    where: {
      inspectionReportId: reportId,
      approvalStatus: { not: PIPE_APPROVED },
    },
  });
  const open = await tx.inspectionApprovalBatch.count({
    where: { inspectionReportId: reportId, status: BATCH_INITIAL },
  });
  return unapproved === 0 && open === 0;
}

/**
 * The report was just approved by its batches: record the move, freeze the first revision
 * and apply the approver's signature, exactly as the direct APPROVED transition does.
 */
export async function recordParentApproval(
  tx: Tx,
  revisions: RevisionService,
  report: InspectionReport,
  userId: string,
  tenantId: string,
): Promise<void> {
  // Only when the status really flips (guard against re-logging an approved parent).
  if (report.status === REPORT_APPROVED_BY_BATCHES) return;

  await tx.inspectionReportTransitionLog.create({
    data: {
      inspectionReportId: report.id,
      fromStatus: report.status,
      toStatus: REPORT_APPROVED_BY_BATCHES,
      userId,
    },
  });

  // First approval: freeze the immutable revision snapshot (after the transition log, so
  // the approver is captured; before the signatures, which are tagged with the revision).
  // Later approvals follow a reopen, whose own snapshot already advanced the revision.
  if (report.revisionNumber === 0) {
    await revisions.createInspectionReportSnapshot(
      tx,
      report.id,
      'Initial approval',
      userId,
      tenantId,
    );
  }

  // A required supervisor signature with none to apply rolls the whole approval back.
  await ensureInspectorSignature(tx, { tenantId, reportId: report.id });
  const approvalSigning = await approvalSigningFor(tx, report);
  await assertApproverCanSign(tx, approvalSigning, userId);
  await applySupervisorSignatures(tx, {
    tenantId,
    reportId: report.id,
    userId,
    signing: approvalSigning,
  });
}

/** Approves the rework report when all its pipes are approved and no batch waits. */
export async function approveChildIfComplete(
  tx: Tx,
  childReportId: string,
  userId: string,
) {
  const unapproved = await tx.childReportSerialNumber.count({
    where: { childReportId, approvalStatus: { not: PIPE_APPROVED } },
  });
  const open = await tx.inspectionApprovalBatch.count({
    where: { childReportId, status: BATCH_INITIAL },
  });
  if (unapproved !== 0 || open !== 0) {
    return tx.childReport.findUnique({ where: { id: childReportId } });
  }

  const current = await tx.childReport.findUnique({
    where: { id: childReportId },
    select: { status: true },
  });
  const approved =
    current && childStatusAfterBatch(current.status, 'ALL_APPROVED');
  const updated = await tx.childReport.update({
    where: { id: childReportId },
    data: { status: approved ?? undefined },
  });
  if (current && approved) {
    await tx.childReportTransitionLog.create({
      data: {
        childReportId,
        fromStatus: current.status,
        toStatus: approved,
        userId,
      },
    });
  }
  return updated;
}

/** A returned rework pipe must be editable again, which needs its report back in inspection. */
export async function reopenChildAfterReturn(
  tx: Tx,
  childReportId: string,
  userId: string,
): Promise<void> {
  const current = await tx.childReport.findUnique({
    where: { id: childReportId },
    select: { status: true },
  });
  const reopened =
    current && childStatusAfterBatch(current.status, 'SOME_RETURNED');
  if (!current || !reopened) return;

  await tx.childReport.update({
    where: { id: childReportId },
    data: { status: reopened },
  });
  await tx.childReportTransitionLog.create({
    data: {
      childReportId,
      fromStatus: current.status,
      toStatus: reopened,
      userId,
    },
  });
}

/** The pipes offered for a batch belong to the report (or rework report) and may be submitted. */
export async function assertSubmittable(
  tx: Tx,
  where: { tenantId: string; reportId: string },
  data: { serialNumberIds: string[]; childReportId?: string },
): Promise<void> {
  const { tenantId, reportId } = where;
  if (data.childReportId) {
    const childReport = await tx.childReport.findFirst({
      where: {
        id: data.childReportId,
        tenantId,
        inspectionReportId: reportId,
      },
    });

    if (!childReport) {
      throw new NotFoundException(
        'Child report not found for this inspection report',
      );
    }

    const crSns = await tx.childReportSerialNumber.findMany({
      where: {
        childReportId: data.childReportId,
        serialNumberId: { in: data.serialNumberIds },
      },
    });
    if (crSns.length !== data.serialNumberIds.length) {
      throw new BadRequestException(
        'One or more serial numbers are not part of this child report',
      );
    }
    for (const sn of crSns) {
      if (!pipeCan(sn.approvalStatus, 'SUBMIT')) {
        throw new BadRequestException(
          `Serial number ${sn.serialNumberId} is in status ${sn.approvalStatus} and cannot be submitted`,
        );
      }
    }
  } else {
    const sns = await tx.serialNumber.findMany({
      where: {
        inspectionReportId: reportId,
        tenantId,
        id: { in: data.serialNumberIds },
      },
    });
    if (sns.length !== data.serialNumberIds.length) {
      throw new BadRequestException(
        'One or more serial numbers are not part of this report',
      );
    }
    for (const sn of sns) {
      if (!pipeCan(sn.approvalStatus, 'SUBMIT')) {
        throw new BadRequestException(
          `Serial number ${sn.serial} is in status ${sn.approvalStatus} and cannot be submitted`,
        );
      }
    }
  }
}
