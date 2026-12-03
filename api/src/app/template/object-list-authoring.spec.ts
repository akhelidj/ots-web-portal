/**
 * `object-list` header fields authored through the Describe wizard (ADR-0014) — unit, no DB.
 *
 * The equipment picker lives on `object-list` fields, so the wizard must be able to author
 * one. Proves: the builder emits the join transform only when such a field exists and binds
 * it on the export entry; the field passes the validator (incl. the engine dry-run); a list
 * exports as "name #number, …"; and a per-serial list is refused (lists are header-only).
 */
import * as ExcelJS from 'exceljs';
import { BadRequestException } from '@nestjs/common';
import { buildDefinition } from './definition-builder';
import { validateDefinition } from './definition-validator';
import { DefineTemplateDto } from './definition-authoring.types';
import { engineMap, ExportDefinition } from '../export/export-engine';
import {
  canon,
  frozenHeader,
  frozenSnapshot,
  makeSerial,
} from '../export/flat-proof.testutil';
import { InspectionData, Snapshot } from '../common/inspection-data.types';

const META = { templateKey: 'TOOLS_FLAT', templateVersion: 1 };

/** The eleven mandatory system roles (a definition cannot be saved without them). */
const ROLE_FIELDS: DefineTemplateDto['fields'] = [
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
  label: role,
  type: 'text' as const,
  required: false,
  scope: 'header' as const,
  role: role as 'customer',
}));

const TOOLS_FIELD: DefineTemplateDto['fields'][number] = {
  token: '{{tools}}',
  label: 'Equipment Used',
  type: 'object-list',
  required: false,
  scope: 'header',
};

const SERIAL_FIELD: DefineTemplateDto['fields'][number] = {
  token: '{{sn}}',
  label: 'Serial Number',
  type: 'text',
  required: false,
  scope: 'item',
  role: 'serialNumber',
};

const dto = (over: Partial<DefineTemplateDto> = {}): DefineTemplateDto => ({
  displayName: 'Tools',
  fields: [...ROLE_FIELDS, SERIAL_FIELD, TOOLS_FIELD],
  ...over,
});

async function exportedCells(
  def: ExportDefinition,
  data: InspectionData,
): Promise<Record<string, string>> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Flat');
  ws.getCell('A1').value = 'Report';
  ws.getCell('B2').value = '{{tools}}';
  ws.getCell('A4').value = 'End';
  const snapshot: Snapshot = frozenSnapshot(frozenHeader({}), {
    serialNumbers: [makeSerial('REC-1', data)],
  } as Partial<Snapshot>);
  await engineMap(def, wb, snapshot, snapshot.serialNumbers);
  const sheets = await canon(
    Buffer.from((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer),
  );
  return sheets[0].cells;
}

describe('object-list header fields (ADR-0014)', () => {
  it('emits the join transform and binds it on the list field only', () => {
    const def = buildDefinition(META, dto());
    expect(def.transforms).toEqual({
      objectList: {
        kind: 'objectListJoin',
        itemFormat: '{name}',
        suffixFormat: ' #{number}',
        separator: ', ',
      },
    });
    const byToken = (t: string) => def.export.global.find((e) => e.token === t);
    expect(byToken('{{tools}}')).toMatchObject({
      field: 'tools',
      transform: 'objectList',
    });
    expect(byToken('{{customer}}')).not.toHaveProperty('transform');
  });

  it('adds no transform at all when there is no list field (definitions unchanged)', () => {
    const plain = dto({ fields: [...ROLE_FIELDS, SERIAL_FIELD] });
    expect(buildDefinition(META, plain).transforms).toEqual({});
  });

  it('passes the validator, engine dry-run included', () => {
    const def = buildDefinition(META, dto());
    expect(
      validateDefinition(
        def,
        new Set([...ROLE_FIELDS.map((f) => f.token), '{{tools}}']),
      ),
    ).toEqual({ ok: true });
  });

  it('exports the rows as "name #number, name"', async () => {
    const def = buildDefinition(META, dto()) as unknown as ExportDefinition;
    const cells = await exportedCells(def, {
      tools: [
        { name: 'OD gauge', number: 'SN-1' },
        { name: 'Caliper', number: '' },
      ],
    } as unknown as InspectionData);
    expect(cells['B2']).toBe('OD gauge #SN-1, Caliper');
  });

  it('refuses a per-serial list', () => {
    const bad = dto({
      fields: [
        {
          token: '{{perSerial}}',
          label: 'Per serial',
          type: 'object-list',
          required: false,
          scope: 'item',
        },
      ],
    });
    expect(() => buildDefinition(META, bad)).toThrow(BadRequestException);
    expect(() => buildDefinition(META, bad)).toThrow(/header field/);
  });
});
