/**
 * A manual statistic (aggregate `manual`) is typed on the report and saved in its header
 * data; the export reads it from the snapshot header instead of computing it from serials.
 */
import { InspectionReportStatus } from '@prisma/client';
import { engineGlobalTokens, ExportDefinition } from './export-engine';
import {
  assembleSnapshotHeader,
  HeaderSourceRow,
} from '../common/snapshot-header';
import { frozenSnapshot } from './flat-proof.testutil';

const DEF: ExportDefinition = {
  transforms: {},
  regions: [],
  export: {
    global: [
      { token: '{{visual}}', statistic: 'visual', whenEmpty: 'N/A' },
      { token: '{{boxes}}', statistic: 'boxes', whenEmpty: 'N/A' },
    ],
    regions: {},
  },
  statistics: [
    { field: 'visual', aggregate: 'manual', combinator: 'and', conditions: [] },
    { field: 'boxes', aggregate: 'count', combinator: 'and', conditions: [] },
  ],
};

const row = (headerData?: Record<string, unknown>): HeaderSourceRow => ({
  id: 'r1',
  poNumber: 'PO',
  reportNumber: 'RN',
  status: 'APPROVED' as InspectionReportStatus,
  customerId: 'c1',
  createdAt: undefined as unknown as string,
  updatedAt: undefined as unknown as string,
  headerData,
});

describe('manual statistic export', () => {
  it('exports the typed value, and falls back to whenEmpty when nothing was typed', () => {
    const typed = engineGlobalTokens(
      DEF,
      frozenSnapshot(assembleSnapshotHeader(row({ visual: ' 7 ' }))),
    );
    expect(typed['{{visual}}']).toBe('7');
    expect(typed['{{boxes}}']).toBe('0'); // a computed statistic is unaffected

    const blank = engineGlobalTokens(
      DEF,
      frozenSnapshot(assembleSnapshotHeader(row())),
    );
    expect(blank['{{visual}}']).toBe('N/A');
  });
});
