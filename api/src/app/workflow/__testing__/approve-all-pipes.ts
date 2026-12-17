import { SerialApprovalStatus } from '@prisma/client';

/**
 * Test setup: a report is approved only when every pipe is, so a test that approves a
 * report directly marks its pipes approved first.
 */
export async function approveAllPipes(
  prisma: {
    serialNumber: {
      updateMany: (args: {
        where: { inspectionReportId: string };
        data: { approvalStatus: SerialApprovalStatus };
      }) => Promise<unknown>;
    };
  },
  reportId: string,
): Promise<void> {
  await prisma.serialNumber.updateMany({
    where: { inspectionReportId: reportId },
    data: { approvalStatus: SerialApprovalStatus.APPROVED },
  });
}
