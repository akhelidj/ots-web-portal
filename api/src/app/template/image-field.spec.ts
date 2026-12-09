/**
 * `image` template fields, unit (no DB): the builder binds the token to the picture, the
 * validator accepts the type, and the export puts the stored picture into the token's cell
 * (header and per serial) and clears the cell when there is no picture.
 */
import * as ExcelJS from 'exceljs';
import { buildDefinition } from './definition-builder';
import { validateDefinition } from './definition-validator';
import { DefineTemplateDto } from './definition-authoring.types';
import {
  engineMap,
  ExportDefinition,
  imageSlot,
} from '../export/export-engine';
import {
  embedSignatures,
  imageSize,
  SignatureImage,
} from '../export/signature-embed';
import {
  frozenHeader,
  frozenSnapshot,
  makeSerial,
} from '../export/flat-proof.testutil';
import { InspectionData, Snapshot } from '../common/inspection-data.types';

const META = { templateKey: 'IMG', templateVersion: 1 };
const ROLES = [
  ['customer', 'customer'],
  ['reportNumber', 'reportNumber'],
  ['poNumber', 'poNumber'],
  ['inspBy', 'inspector'],
  ['apprBy', 'supervisor'],
  ['inspDate', 'inspectionDate'],
  ['inspSig', 'inspectorSignature'],
  ['supSig', 'supervisorSignature'],
  ['inspSigDate', 'inspectorSignatureDate'],
  ['supSigDate', 'supervisorSignatureDate'],
].map(([key, role]) => ({
  token: `{{${key}}}`,
  label: role as string,
  type: 'text' as const,
  required: false,
  scope: 'header' as const,
  role: role as 'customer',
}));

const FIELDS: DefineTemplateDto['fields'] = [
  ...ROLES,
  {
    token: '{{sn}}',
    label: 'Serial',
    type: 'text',
    required: true,
    scope: 'item',
    role: 'serialNumber',
  },
  {
    token: '{{cover}}',
    label: 'Cover photo',
    type: 'image',
    required: false,
    scope: 'header',
  },
  {
    token: '{{thread}}',
    label: 'Thread photo',
    type: 'image',
    required: false,
    scope: 'item',
  },
];
const TOKENS = new Set(FIELDS.map((f) => f.token));
const dto: DefineTemplateDto = {
  displayName: 'Images',
  fields: FIELDS,
  region: { marker: '{{sn}}' },
};

/** Structurally-PNG bytes: ExcelJS stores the buffer as is. */
function png(w = 400, h = 300): Buffer {
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(w, 8);
  ihdr.writeUInt32BE(h, 12);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ihdr,
  ]);
}

describe('image fields', () => {
  const def = buildDefinition(META, dto);

  it('binds each image token to its field and flags it as a picture', () => {
    expect(
      def.export.global.find((e) => e.token === '{{cover}}'),
    ).toMatchObject({
      field: 'cover',
      image: true,
    });
    const rows = Object.values(def.export.regions).flat();
    expect(rows.find((e) => e.token === '{{thread}}')).toMatchObject({
      field: 'thread',
      image: true,
    });
  });

  it('is accepted by the validator', () => {
    expect(validateDefinition(def, TOKENS)).toEqual({ ok: true });
  });

  it('reads the dimensions of a PNG and a JPEG', () => {
    expect(imageSize(png(640, 480))).toEqual({ w: 640, h: 480 });
    // SOI, APP0 (len 16), SOF0 (h=300, w=500)
    const jpeg = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]),
      Buffer.alloc(14),
      Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x01, 0xf4]),
      Buffer.alloc(10),
    ]);
    expect(imageSize(jpeg)).toEqual({ w: 500, h: 300 });
    expect(imageSize(Buffer.from('nope'))).toBeNull();
  });

  async function exportWith(
    header: Record<string, unknown>,
    rows: { serial: string; data: InspectionData }[],
    images: Record<string, SignatureImage>,
  ) {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('R');
    ws.getCell('A1').value = '{{cover}}';
    ws.mergeCells('A1:C4');
    ws.getCell('A6').value = '{{sn}}';
    ws.getCell('B6').value = '{{thread}}';
    ws.getRow(6).height = 90;
    ws.getColumn(2).width = 24;
    const snapshot: Snapshot = frozenSnapshot(frozenHeader(header), {
      serialNumbers: rows.map((r) => makeSerial(r.serial, r.data)),
    } as Partial<Snapshot>);
    await engineMap(
      def as unknown as ExportDefinition,
      wb,
      snapshot,
      snapshot.serialNumbers,
    );
    embedSignatures(wb, images);
    const out = new ExcelJS.Workbook();
    await out.xlsx.load(
      (await wb.xlsx.writeBuffer()) as unknown as Parameters<
        typeof out.xlsx.load
      >[0],
    );
    return out.getWorksheet('R')!;
  }

  it('puts the header picture on its cell and a per-serial picture on its row', async () => {
    const ws = await exportWith(
      { cover: 'img-h' },
      [
        { serial: 'A', data: { thread: 'img-a' } as unknown as InspectionData },
        { serial: 'B', data: { thread: 'img-b' } as unknown as InspectionData },
      ],
      {
        [imageSlot('img-h')]: { bytes: png(), photo: true },
        [imageSlot('img-a')]: { bytes: png(), photo: true },
        [imageSlot('img-b')]: { bytes: png(), photo: true },
      },
    );
    const at = ws
      .getImages()
      .map((i) => [i.range.tl.nativeCol, i.range.tl.nativeRow])
      .sort();
    expect(at).toEqual([
      [1, 0], // header cover, centred inside its merged box starting at A1
      [1, 5], // serial A, B6
      [1, 6], // serial B, B7
    ]);
    expect(ws.getCell('A1').text).toBe('');
    expect(ws.getCell('B6').text).toBe('');
  });

  it('leaves the cell blank, with no leftover placeholder, when there is no picture', async () => {
    const ws = await exportWith(
      {},
      [{ serial: 'A', data: { thread: 'gone' } as unknown as InspectionData }],
      {},
    );
    expect(ws.getImages()).toHaveLength(0);
    expect(ws.getCell('A1').text).toBe('');
    expect(ws.getCell('B6').text).toBe('');
  });
});
