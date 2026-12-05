import { LocalSerialNumber } from '@portal/core/offline/models/types';
import { TemplateFormDefinition } from '@portal/core/schemas/definition-to-form-schema';
import { computeStatistics } from './computed-statistics';

const sn = (
  value: string,
  data: Record<string, unknown>,
): LocalSerialNumber => ({
  id: `id-${value}`,
  inspectionReportId: 'r1',
  value,
  version: 1,
  inspectionJson: data,
});

const stat = (key: string, label: string) => ({
  key,
  label,
  type: 'statistic',
  required: false,
  scope: 'header',
});

const DEFINITION = {
  templateKey: 'T',
  templateVersion: 1,
  regions: [{ id: 'serials' }],
  disposition: { source: ['emi'], requiredForApproval: false },
  fields: [
    stat('boxRepair', 'Box need repair'),
    stat('pinRepair', 'Pin need repair'),
    stat('rework', 'Reworked'),
    stat('avgOd', 'Average OD'),
  ],
  statistics: [
    {
      field: 'boxRepair',
      aggregate: 'count',
      combinator: 'and',
      conditions: [{ field: 'box', op: 'eq', value: 'REPAIR' }],
    },
    {
      field: 'pinRepair',
      aggregate: 'count',
      combinator: 'and',
      conditions: [{ field: 'pin', op: 'eq', value: 'REPAIR' }],
    },
    {
      field: 'rework',
      aggregate: 'count',
      combinator: 'and',
      conditions: [{ field: '$disposition', op: 'eq', value: 'REWORK' }],
    },
    {
      field: 'avgOd',
      aggregate: 'avg',
      of: 'od',
      combinator: 'and',
      conditions: [{ field: 'box', op: 'eq', value: 'NOPE' }],
    },
  ],
} as unknown as TemplateFormDefinition;

describe('computeStatistics (ADR-0015)', () => {
  const serials = [
    sn('A1', { box: 'REPAIR', pin: 'OK', emi: 'PASS', od: '10' }),
    sn('A2', { box: 'OK', pin: 'REPAIR', emi: 'REWORK', od: '12' }),
    sn('A3', { box: 'REPAIR', pin: 'REPAIR', emi: 'REWORK', od: '14' }),
  ];

  it('builds one card per statistic field, with its matching serials', () => {
    expect(computeStatistics(DEFINITION, serials)).toEqual([
      {
        id: 'stat:boxRepair',
        label: 'Box need repair',
        value: '2',
        serials: ['A1', 'A3'],
      },
      {
        id: 'stat:pinRepair',
        label: 'Pin need repair',
        value: '2',
        serials: ['A2', 'A3'],
      },
      {
        id: 'stat:rework',
        label: 'Reworked',
        value: '2',
        serials: ['A2', 'A3'],
      },
      { id: 'stat:avgOd', label: 'Average OD', value: '—', serials: [] },
    ]);
  });

  it('follows the serials: a card updates when a serial changes', () => {
    const changed = [
      ...serials.slice(0, 2),
      sn('A3', { box: 'OK', pin: 'OK', emi: 'PASS' }),
    ];
    const [box] = computeStatistics(DEFINITION, changed);
    expect(box.value).toBe('1');
    expect(box.serials).toEqual(['A1']);
  });

  it('counts 0 on an empty report', () => {
    expect(computeStatistics(DEFINITION, [])[0]).toMatchObject({
      value: '0',
      serials: [],
    });
  });

  it('yields nothing for a template without statistics, or no definition', () => {
    expect(computeStatistics(null, serials)).toEqual([]);
    expect(
      computeStatistics({ ...DEFINITION, statistics: undefined }, serials),
    ).toEqual([]);
  });

  describe('a manual statistic', () => {
    const MANUAL = {
      ...DEFINITION,
      fields: [stat('visual', 'Visual rejects')],
      statistics: [
        {
          field: 'visual',
          aggregate: 'manual',
          combinator: 'and',
          conditions: [],
        },
      ],
    } as unknown as TemplateFormDefinition;

    it('shows what was typed on the report, with no serials', () => {
      expect(computeStatistics(MANUAL, serials, { visual: ' 7 ' })).toEqual([
        {
          id: 'stat:visual',
          label: 'Visual rejects',
          value: '7',
          serials: [],
          manualField: 'visual',
        },
      ]);
    });

    it('shows a dash until something is typed', () => {
      expect(computeStatistics(MANUAL, serials)[0]).toMatchObject({
        value: '—',
        manualField: 'visual',
      });
    });
  });
});
