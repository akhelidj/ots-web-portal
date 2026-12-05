/**
 * Template-defined statistics (ADR-0015) — unit, no DB.
 *
 * Proves the whole authoring chain: the builder emits a `statistic` export entry plus the
 * rule, the validator accepts a well-formed rule and refuses each kind of bad one, and the
 * export engine writes the COMPUTED value (including 0) into the statistic's cell.
 */
import * as ExcelJS from 'exceljs';
import { BadRequestException } from '@nestjs/common';
import { buildDefinition } from './definition-builder';
import { validateDefinition } from './definition-validator';
import {
  DefineTemplateDto,
  StatisticDefinition,
} from './definition-authoring.types';
import { engineMap, ExportDefinition } from '../export/export-engine';
import {
  canon,
  frozenHeader,
  frozenSnapshot,
  makeSerial,
} from '../export/flat-proof.testutil';
import { InspectionData, Snapshot } from '../common/inspection-data.types';

const META = { templateKey: 'STATS', templateVersion: 1 };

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

const item = (
  key: string,
  type: DefineTemplateDto['fields'][number]['type'],
  extra: Partial<DefineTemplateDto['fields'][number]> = {},
): DefineTemplateDto['fields'][number] => ({
  token: `{{${key}}}`,
  label: key,
  type,
  required: false,
  scope: 'item',
  ...extra,
});

const FIELDS: DefineTemplateDto['fields'] = [
  ...ROLE_FIELDS,
  item('sn', 'text', { role: 'serialNumber' }),
  item('boxState', 'select', { options: ['OK', 'REPAIR'] }),
  item('pinState', 'select', { options: ['OK', 'REPAIR'] }),
  item('odMin', 'number'),
  item('odMax', 'number'),
  item('note', 'text'),
  item('inService', 'boolean'),
  {
    token: '{{boxRepair}}',
    label: 'Box need repair',
    type: 'statistic',
    required: false,
    scope: 'header',
  },
];

const BOX_RULE: StatisticDefinition = {
  field: 'boxRepair',
  aggregate: 'count',
  combinator: 'and',
  conditions: [{ field: 'boxState', op: 'eq', value: 'REPAIR' }],
};

const TOKENS = new Set(FIELDS.map((f) => f.token));

const dto = (
  statistics: StatisticDefinition[] = [BOX_RULE],
  fields = FIELDS,
  withDisposition = true,
): DefineTemplateDto => ({
  displayName: 'Stats',
  fields,
  region: { marker: '{{sn}}' },
  disposition: withDisposition
    ? { field: 'boxState', requiredForApproval: false }
    : undefined,
  statistics,
});

const verdict = (d: DefineTemplateDto) =>
  validateDefinition(buildDefinition(META, d), TOKENS);

describe('statistics authoring (ADR-0015)', () => {
  it('emits a statistic export entry and the rule; omits both when none is authored', () => {
    const def = buildDefinition(META, dto());
    expect(def.export.global.find((e) => e.token === '{{boxRepair}}')).toEqual({
      token: '{{boxRepair}}',
      statistic: 'boxRepair',
    });
    expect(def.statistics).toEqual([BOX_RULE]);
    expect(def.fields.find((f) => f.key === 'boxRepair')?.type).toBe(
      'statistic',
    );

    const plain = buildDefinition(
      META,
      dto(
        [],
        FIELDS.filter((f) => f.type !== 'statistic'),
      ),
    );
    expect(plain).not.toHaveProperty('statistics');
  });

  it('accepts a well-formed rule, including field-vs-field and disposition tests', () => {
    expect(verdict(dto())).toEqual({ ok: true });
    expect(
      verdict(
        dto([
          {
            ...BOX_RULE,
            combinator: 'or',
            conditions: [
              { field: 'odMin', op: 'lt', valueField: 'odMax' },
              { field: '$disposition', op: 'in', values: ['REWORK', 'SCRAP'] },
              { field: 'note', op: 'notEmpty' },
              { field: 'inService', op: 'eq', value: 'true' },
            ],
          },
        ]),
      ),
    ).toEqual({ ok: true });
  });

  it('counts the fields the conditions are on, and needs at least one condition', () => {
    const rule: StatisticDefinition = {
      field: 'boxRepair',
      aggregate: 'countFields',
      combinator: 'or',
      conditions: [
        { field: 'boxState', op: 'eq', value: 'REPAIR' },
        { field: 'pinState', op: 'eq', value: 'REPAIR' },
      ],
    };
    expect(verdict(dto([rule]))).toEqual({ ok: true });
    const bad = verdict(dto([{ ...rule, conditions: [] }]));
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad)).toContain('at least one condition');
    expect(verdict(dto([{ ...rule, of: 'odMin' }])).ok).toBe(false); // "of" is for sum/avg/min/max only
  });

  it('accepts a manual statistic with no conditions, and refuses one with conditions', () => {
    const manual: StatisticDefinition = {
      field: 'boxRepair',
      aggregate: 'manual',
      combinator: 'and',
      conditions: [],
    };
    expect(verdict(dto([manual]))).toEqual({ ok: true });
    const bad = verdict(dto([{ ...manual, conditions: BOX_RULE.conditions }]));
    expect(bad.ok).toBe(false);
    expect(JSON.stringify(bad)).toContain('cannot have conditions');
    expect(verdict(dto([{ ...manual, of: 'odMax' }])).ok).toBe(false);
  });

  it('accepts a numeric aggregate over a number field', () => {
    expect(
      verdict(dto([{ ...BOX_RULE, aggregate: 'avg', of: 'odMax' }])),
    ).toEqual({ ok: true });
  });

  it('refuses a disposition test when the template designates no disposition', () => {
    const rule = {
      ...BOX_RULE,
      conditions: [{ field: '$disposition', op: 'eq' as const, value: 'PASS' }],
    };
    expect(verdict(dto([rule]))).toEqual({ ok: true });
    expect(verdict(dto([rule], FIELDS, false))).toMatchObject({
      ok: false,
      check: 'statistics',
    });
  });

  it('requires a rule for every statistic field, and a field for every rule', () => {
    expect(verdict(dto([]))).toMatchObject({
      ok: false,
      check: 'statistics',
      reason: expect.stringContaining('Every statistic field needs a rule'),
    });
    expect(
      verdict(dto([BOX_RULE, { ...BOX_RULE, field: 'ghost' }])),
    ).toMatchObject({ ok: false, check: 'statistics' });
    expect(verdict(dto([BOX_RULE, BOX_RULE]))).toMatchObject({
      ok: false,
      reason: expect.stringContaining('more than one rule'),
    });
  });

  it.each<[string, Partial<StatisticDefinition>]>([
    ['an unknown aggregate', { aggregate: 'median' as never }],
    ['sum without a field', { aggregate: 'sum' }],
    ['sum over a non-number field', { aggregate: 'sum', of: 'note' }],
    ['count with an "of" field', { of: 'odMin' }],
    ['a bad combinator', { combinator: 'xor' as never }],
    [
      'a condition on a field the template lacks',
      { conditions: [{ field: 'nope', op: 'eq', value: 'x' }] },
    ],
    [
      'an unknown operator',
      { conditions: [{ field: 'boxState', op: 'like' as never, value: 'x' }] },
    ],
    [
      'a numeric op on a text field',
      { conditions: [{ field: 'boxState', op: 'gt', value: '1' }] },
    ],
    [
      'a select value that is not an option',
      { conditions: [{ field: 'boxState', op: 'eq', value: 'BROKEN' }] },
    ],
    [
      'a disposition that does not exist',
      { conditions: [{ field: '$disposition', op: 'eq', value: 'MAYBE' }] },
    ],
    [
      'a non-numeric value on a number field',
      { conditions: [{ field: 'odMin', op: 'eq', value: 'abc' }] },
    ],
    [
      'a yes/no field tested against text',
      { conditions: [{ field: 'inService', op: 'eq', value: 'maybe' }] },
    ],
    [
      'both a value and another field',
      {
        conditions: [
          { field: 'odMin', op: 'lt', value: '3', valueField: 'odMax' },
        ],
      },
    ],
    [
      'neither a value nor another field',
      { conditions: [{ field: 'odMin', op: 'lt' }] },
    ],
    [
      'a comparison against a field the template lacks',
      { conditions: [{ field: 'odMin', op: 'lt', valueField: 'nope' }] },
    ],
    [
      'a value on an "empty" test',
      { conditions: [{ field: 'note', op: 'empty', value: 'x' }] },
    ],
    [
      'an empty "in" list',
      { conditions: [{ field: 'boxState', op: 'in', values: [] }] },
    ],
  ])('refuses %s', (_name, over) => {
    expect(verdict(dto([{ ...BOX_RULE, ...over }]))).toMatchObject({
      ok: false,
      check: 'statistics',
    });
  });

  it('refuses a per-serial statistic field', () => {
    const bad = dto([], [...FIELDS, item('perSerial', 'statistic')]);
    expect(() => buildDefinition(META, bad)).toThrow(BadRequestException);
    expect(() => buildDefinition(META, bad)).toThrow(/header field/);
  });

  it('refuses a statistic field that carries a role or is required', () => {
    const roled = FIELDS.map((f) =>
      f.type === 'statistic' ? { ...f, required: true } : f,
    );
    expect(verdict(dto([BOX_RULE], roled))).toMatchObject({
      ok: false,
      check: 'statistics',
    });
  });
});

async function exportedCell(
  def: ExportDefinition,
  rows: { serial: string; data: InspectionData; disposition?: string }[],
): Promise<string> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Flat');
  ws.getCell('A1').value = 'Report';
  ws.getCell('B2').value = '{{boxRepair}}';
  ws.getCell('A4').value = 'End';
  const snapshot: Snapshot = frozenSnapshot(frozenHeader({}), {
    serialNumbers: rows.map((r) => ({
      ...makeSerial(r.serial, r.data),
      disposition: r.disposition ?? null,
    })),
  } as Partial<Snapshot>);
  await engineMap(def, wb, snapshot, snapshot.serialNumbers);
  const sheets = await canon(
    Buffer.from((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer),
  );
  return sheets[0].cells['B2'];
}

describe('statistics export', () => {
  const def = buildDefinition(META, dto()) as unknown as ExportDefinition;
  const data = (boxState: string) =>
    ({ boxState }) as unknown as InspectionData;

  it('writes the computed count into the statistic cell', async () => {
    expect(
      await exportedCell(def, [
        { serial: 'A', data: data('REPAIR') },
        { serial: 'B', data: data('OK') },
        { serial: 'C', data: data('REPAIR') },
      ]),
    ).toBe('2');
  });

  it('writes 0 (not a blank) when nothing matches', async () => {
    expect(await exportedCell(def, [{ serial: 'A', data: data('OK') }])).toBe(
      '0',
    );
  });

  it('writes a percentage with its sign', async () => {
    const pct = buildDefinition(
      META,
      dto([{ ...BOX_RULE, aggregate: 'percent' }]),
    ) as unknown as ExportDefinition;
    expect(
      await exportedCell(pct, [
        { serial: 'A', data: data('REPAIR') },
        { serial: 'B', data: data('OK') },
      ]),
    ).toBe('50%');
  });
});
