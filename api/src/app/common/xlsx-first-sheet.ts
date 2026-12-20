import JSZip from 'jszip';

/**
 * The path of a workbook's first sheet inside the .xlsx zip, whatever Excel or ExcelJS
 * named the file. Sheet files are named after the sheet's id, not its position, so a
 * workbook whose first tab was deleted or re-created has no `sheet1.xml`. The workbook
 * lists its sheets in tab order, and its relationships say which file each one is.
 * Every reader of a template's sheet goes through here.
 */
export async function firstSheetPath(zip: JSZip): Promise<string | null> {
  const workbook = await zip.file('xl/workbook.xml')?.async('string');
  const rels = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
  if (workbook && rels) {
    const rid = workbook.match(/<sheet\b[^>]*\br:id="([^"]+)"/)?.[1];
    if (rid) {
      for (const rel of rels.match(/<Relationship\b[^>]*>/g) ?? []) {
        if (rel.match(/\bId="([^"]+)"/)?.[1] !== rid) continue;
        const target = rel.match(/\bTarget="([^"]+)"/)?.[1];
        if (target) {
          return target.startsWith('/')
            ? target.slice(1)
            : `xl/${target.replace(/^\.\//, '')}`;
        }
      }
    }
  }
  return zip.file('xl/worksheets/sheet1.xml')
    ? 'xl/worksheets/sheet1.xml'
    : null;
}
