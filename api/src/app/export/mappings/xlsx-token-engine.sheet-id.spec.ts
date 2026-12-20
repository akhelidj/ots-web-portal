/**
 * ExcelJS writes each sheet to `xl/worksheets/sheet<id>.xml`. A template whose first tab was
 * deleted or re-created in Excel has a first sheet whose id is not 1, so the export used to
 * stop with "Could not read worksheet XML from template".
 */
import * as ExcelJS from 'exceljs';
import { expandRegionAndSubstitute } from './xlsx-token-engine';

async function render(sheetId: number): Promise<string> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Report');
  sheet.getCell('A1').value = '{{customer}}';
  (sheet as { id: number }).id = sheetId;

  await expandRegionAndSubstitute(workbook, [], {
    rowTokenKeys: [],
    globalTokens: { '{{customer}}': 'ACME' },
    rowTokensFor: () => ({}),
  });
  return String(workbook.worksheets[0].getCell('A1').value);
}

describe('expandRegionAndSubstitute: sheet file name', () => {
  it('works when the first sheet has id 1', async () => {
    await expect(render(1)).resolves.toBe('ACME');
  });

  it('works when the first sheet has another id', async () => {
    await expect(render(2)).resolves.toBe('ACME');
  });
});
