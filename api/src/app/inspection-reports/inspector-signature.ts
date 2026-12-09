import type { Prisma } from '@prisma/client';
import {
  freezeSignatureForReport,
  INSPECTOR_SIGNATURE_SLOT,
} from '../signatures/freeze-signature';
import { resolveInspectorUserId } from './last-inspector';

/**
 * Make sure the report carries the CURRENT inspector's signature when it is approved.
 *
 * The inspector's signature is normally frozen at submission. Two ways to reach APPROVED
 * skip that or leave it stale: approving a report straight out of CLOSED (never submitted
 * this round), and more work by another person after the last submission. Without this the
 * export prints the inspector's name with no picture, or with the picture of someone who
 * is no longer the inspector. Nothing is written when the latest frozen picture already
 * belongs to the inspector, so a re-registered signature never replaces a frozen one.
 */
export async function ensureInspectorSignature(
  tx: Prisma.TransactionClient,
  args: { tenantId: string; reportId: string },
): Promise<void> {
  const inspectorId = await resolveInspectorUserId(
    tx as never,
    args.tenantId,
    args.reportId,
  );
  if (!inspectorId) return;
  const latest = await tx.reportSignature.findFirst({
    where: {
      tenantId: args.tenantId,
      inspectionReportId: args.reportId,
      slot: INSPECTOR_SIGNATURE_SLOT,
    },
    orderBy: { signedAt: 'desc' },
    select: { signedById: true },
  });
  if (latest?.signedById === inspectorId) return;
  await freezeSignatureForReport(tx, {
    tenantId: args.tenantId,
    inspectionReportId: args.reportId,
    slot: INSPECTOR_SIGNATURE_SLOT,
    userId: inspectorId,
  });
}
