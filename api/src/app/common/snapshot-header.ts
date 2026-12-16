import { InspectionReportStatus } from '@prisma/client';
import { Snapshot } from './inspection-data.types';

/** The columns `assembleSnapshotHeader` reads from an `InspectionReport` row. */
export interface HeaderSourceRow {
  id: string;
  poNumber: string;
  reportNumber: string | null;
  status: InspectionReportStatus;
  customerId: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  // Generic, definition-keyed header store — the ONLY header-field source.
  headerData?: unknown;
}

/**
 * Builds `snapshot.header`: report metadata plus every key of `headerData`. Used by both the
 * revision snapshot and the live export, so they cannot differ.
 */
export function assembleSnapshotHeader(
  row: HeaderSourceRow,
): Snapshot['header'] {
  const generic =
    row.headerData && typeof row.headerData === 'object'
      ? (row.headerData as Record<string, unknown>)
      : {};

  return {
    id: row.id,
    poNumber: row.poNumber,
    reportNumber: row.reportNumber,
    status: row.status,
    customerId: row.customerId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    // Generic, definition-keyed header fields — the only header-value source.
    ...generic,
  };
}
