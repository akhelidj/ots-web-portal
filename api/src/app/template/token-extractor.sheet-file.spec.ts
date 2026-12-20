/**
 * A template whose first tab was re-created in Excel keeps its data in another file than
 * `sheet1.xml`. The extractor must read the same tokens from it.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { TokenExtractorService } from './token-extractor.service';

const REAL = readFileSync(
  resolve(__dirname, '../../../scripts/valid-template.xlsx'),
);

describe('TokenExtractorService with a first sheet that is not sheet1.xml', () => {
  it('reads the same tokens as the original', async () => {
    const zip = await JSZip.loadAsync(REAL);
    const sheet = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    zip.remove('xl/worksheets/sheet1.xml');
    zip.file('xl/worksheets/sheet3.xml', sheet);
    const rels = await zip.file('xl/_rels/workbook.xml.rels')!.async('string');
    expect(rels).toContain('worksheets/sheet1.xml');
    zip.file(
      'xl/_rels/workbook.xml.rels',
      rels.replace('worksheets/sheet1.xml', 'worksheets/sheet3.xml'),
    );
    const moved = await zip.generateAsync({ type: 'nodebuffer' });

    const extractor = new TokenExtractorService();
    const expected = await extractor.extractTokens(REAL);
    const actual = await extractor.extractTokens(moved);

    expect(expected.length).toBeGreaterThan(40);
    expect(actual).toEqual(expected);
  });
});
