/**
 * What a stored value prints as in the export (engine, no DB).
 *
 * A yes/no field is stored as a boolean (older rows: the text 'true'/'false'). The export
 * must show it as Yes or No, the same words the inspection form shows, in every status.
 * A "No" used to print as an empty cell and a "Yes" as the word "true". A real zero is a
 * measurement and prints as 0, not as an empty cell.
 */
import * as ExcelJS from 'exceljs';
import {
  engineGlobalTokens,
  engineMap,
  engineRowTokens,
  ExportDefinition,
} from './export-engine';
import { canon, frozenSnapshot, makeSerial } from './flat-proof.testutil';

const DEF: ExportDefinition = {
  transforms: {
    box: {
      kind: 'booleanMap',
      whenTrue: 'X',
      whenFalse: '',
      whenNullish: '',
    },
  },
  regions: [{ id: 'pipes', chunkSize: null }],
  export: {
    global: [{ token: '{{flag}}', field: 'flag', whenEmpty: 'N/A' }],
    regions: {
      pipes: [
        { token: '{{sn}}', source: 'rowSerial' },
        { token: '{{corr}}', field: 'corr', whenEmpty: 'N/A' },
        { token: '{{count}}', field: 'count', whenEmpty: 'N/A' },
        { token: '{{legacy}}', field: 'corr', transform: 'box' },
      ],
    },
  },
};

function row(data: Record<string, unknown>) {
  const serial = makeSerial('SN-1', data);
  return engineRowTokens(DEF, frozenSnapshot(undefined, {}), serial);
}

describe('export value text', () => {
  it('prints a yes/no true as Yes', () => {
    expect(row({ corr: true })['{{corr}}']).toBe('Yes');
  });

  it('prints a yes/no false as No, not an empty cell', () => {
    expect(row({ corr: false })['{{corr}}']).toBe('No');
  });

  it('reads the text true and false the way the form does', () => {
    expect(row({ corr: 'true' })['{{corr}}']).toBe('Yes');
    expect(row({ corr: 'false' })['{{corr}}']).toBe('No');
  });

  it('leaves an unanswered yes/no on its fallback', () => {
    expect(row({})['{{corr}}']).toBe('N/A');
    expect(row({ corr: null })['{{corr}}']).toBe('N/A');
    expect(row({ corr: '' })['{{corr}}']).toBe('N/A');
  });

  it('prints a measured zero as 0', () => {
    expect(row({ count: 0 })['{{count}}']).toBe('0');
    expect(row({ count: '0' })['{{count}}']).toBe('0');
  });

  it('prints a header yes/no the same way', () => {
    const snap = frozenSnapshot();
    snap.header['flag'] = false;
    expect(engineGlobalTokens(DEF, snap)['{{flag}}']).toBe('No');
    snap.header['flag'] = true;
    expect(engineGlobalTokens(DEF, snap)['{{flag}}']).toBe('Yes');
  });

  it('keeps a template that declares its own box mapping as authored', () => {
    expect(row({ corr: true })['{{legacy}}']).toBe('X');
    expect(row({ corr: false })['{{legacy}}']).toBe('');
  });

  it('writes Yes and No into the exported workbook cells', async () => {
    const serials = [
      makeSerial('SN-1', { corr: true }),
      makeSerial('SN-2', { corr: false }),
    ];
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Report');
    ws.getCell('A5').value = '{{sn}}';
    ws.getCell('B5').value = '{{corr}}';
    const loaded = new ExcelJS.Workbook();
    await loaded.xlsx.load(
      Buffer.from(
        (await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer,
      ) as unknown as ArrayBuffer,
    );
    await engineMap(
      DEF,
      loaded,
      frozenSnapshot(undefined, { serialNumbers: serials }),
      serials,
    );
    const out = Buffer.from(
      (await loaded.xlsx.writeBuffer()) as unknown as ArrayBuffer,
    );
    const cells = (await canon(out))[0]!.cells;
    expect(cells['B5']).toBe('Yes');
    expect(cells['B6']).toBe('No');
  });
});
