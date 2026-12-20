import JSZip from 'jszip';
import { firstSheetPath } from './xlsx-first-sheet';

async function book(sheets: { id: number; file: string }[]) {
  const zip = new JSZip();
  zip.file(
    'xl/workbook.xml',
    `<workbook><sheets>${sheets
      .map(
        (s) => `<sheet name="S${s.id}" sheetId="${s.id}" r:id="rId${s.id}"/>`,
      )
      .join('')}</sheets></workbook>`,
  );
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<Relationships>${sheets
      .map(
        (s) =>
          `<Relationship Id="rId${s.id}" Type="x" Target="worksheets/${s.file}"/>`,
      )
      .join('')}</Relationships>`,
  );
  for (const s of sheets) zip.file(`xl/worksheets/${s.file}`, '<worksheet/>');
  return JSZip.loadAsync(await zip.generateAsync({ type: 'nodebuffer' }));
}

describe('firstSheetPath', () => {
  it('finds sheet1.xml in a normal workbook', async () => {
    const zip = await book([{ id: 1, file: 'sheet1.xml' }]);
    expect(await firstSheetPath(zip)).toBe('xl/worksheets/sheet1.xml');
  });

  it('finds the first sheet when its file is not sheet1.xml', async () => {
    const zip = await book([{ id: 3, file: 'sheet3.xml' }]);
    expect(await firstSheetPath(zip)).toBe('xl/worksheets/sheet3.xml');
  });

  it('takes the first tab, not the lowest file number', async () => {
    const zip = await book([
      { id: 5, file: 'sheet5.xml' },
      { id: 2, file: 'sheet2.xml' },
    ]);
    expect(await firstSheetPath(zip)).toBe('xl/worksheets/sheet5.xml');
  });

  it('falls back to sheet1.xml with no workbook listing, and to null with nothing', async () => {
    const zip = new JSZip();
    zip.file('xl/worksheets/sheet1.xml', '<worksheet/>');
    expect(await firstSheetPath(zip)).toBe('xl/worksheets/sheet1.xml');
    expect(await firstSheetPath(new JSZip())).toBeNull();
  });
});
