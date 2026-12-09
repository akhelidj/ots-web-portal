/**
 * One-off data fix: a report whose frozen INSPECTOR signature belongs to the wrong person
 * (the old batch-submit attribution bug). Dry run by default.
 *
 *   npx -y tsx api/scripts/fix-report-inspector-signature.ts <reportId>
 *   npx -y tsx api/scripts/fix-report-inspector-signature.ts <reportId> --inspector <email> --apply
 *
 * Uses DATABASE_URL from the environment (or api/.env). Without --apply nothing is written.
 * With --apply it adds ONE new INSPECTOR signature row frozen from the named user's current
 * signature, in a transaction. Old rows are kept as history; the export reads the latest.
 */
import * as dotenv from 'dotenv';
dotenv.config({ path: 'api/.env' });
import { PrismaClient } from '@prisma/client';

const INSPECTOR_SLOT = 'inspectorSignature';

async function main() {
  const args = process.argv.slice(2);
  const reportId = args.find((a) => !a.startsWith('--') && a.includes('-'));
  const emailIdx = args.indexOf('--inspector');
  const email = emailIdx >= 0 ? args[emailIdx + 1] : undefined;
  const apply = args.includes('--apply');
  if (!reportId)
    throw new Error('Usage: <reportId> [--inspector <email>] [--apply]');

  const prisma = new PrismaClient();
  try {
    const report = await prisma.inspectionReport.findUnique({
      where: { id: reportId },
      select: { id: true, tenantId: true, status: true, revisionNumber: true },
    });
    if (!report) throw new Error(`No report ${reportId}`);
    console.log('Report', report);

    const name = async (id: string | null) =>
      id
        ? ((await prisma.user.findUnique({
            where: { id },
            select: { name: true, email: true },
          })) ?? id)
        : null;

    console.log('\nTransition log:');
    const logs = await prisma.inspectionReportTransitionLog.findMany({
      where: { inspectionReportId: reportId },
      orderBy: { timestamp: 'asc' },
    });
    for (const l of logs) {
      console.log(
        ' ',
        l.timestamp.toISOString(),
        l.fromStatus,
        '->',
        l.toStatus,
        JSON.stringify(await name(l.userId)),
      );
    }

    console.log('\nStored signatures:');
    const sigs = await prisma.reportSignature.findMany({
      where: { inspectionReportId: reportId },
      orderBy: { signedAt: 'asc' },
    });
    for (const s of sigs) {
      console.log(
        ' ',
        s.signedAt.toISOString(),
        s.slot,
        'rev',
        s.revisionNumber,
        JSON.stringify(await name(s.signedById)),
        s.hash.slice(0, 10),
      );
    }

    console.log('\nBatch audit entries:');
    const audits = await prisma.auditLog.findMany({
      where: {
        inspectionReportId: reportId,
        entity: 'InspectionApprovalBatch',
      },
      orderBy: { timestamp: 'asc' },
    });
    for (const a of audits) {
      console.log(
        ' ',
        a.timestamp.toISOString(),
        a.action,
        JSON.stringify(await name(a.userId)),
      );
    }

    if (!email) {
      console.log(
        '\nDry run only. Re-run with --inspector <email> to see the change.',
      );
      return;
    }
    const inspector = await prisma.user.findFirst({
      where: { email, tenantId: report.tenantId },
      select: { id: true, name: true },
    });
    if (!inspector) throw new Error(`No user ${email} in this report's tenant`);
    const current = await prisma.userSignature.findUnique({
      where: { userId: inspector.id },
    });
    if (!current)
      throw new Error(`${inspector.name} has no registered signature`);
    const latest = [...sigs].reverse().find((s) => s.slot === INSPECTOR_SLOT);
    if (latest?.signedById === inspector.id) {
      console.log(
        `\nAlready correct: latest INSPECTOR signature is ${inspector.name}'s. Nothing to do.`,
      );
      return;
    }
    console.log(
      `\nWOULD add INSPECTOR signature for ${inspector.name} (replacing the latest, signed by ${JSON.stringify(await name(latest?.signedById ?? null))}).`,
    );
    if (!apply) {
      console.log('Dry run: nothing written. Add --apply to write it.');
      return;
    }
    await prisma.$transaction(async (tx) => {
      await tx.reportSignature.create({
        data: {
          tenantId: report.tenantId,
          inspectionReportId: reportId,
          slot: INSPECTOR_SLOT,
          signedById: inspector.id,
          storageKey: current.storageKey,
          hash: current.hash,
          revisionNumber: 0,
        },
      });
    });
    console.log('Done. Re-export the report to see it.');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
