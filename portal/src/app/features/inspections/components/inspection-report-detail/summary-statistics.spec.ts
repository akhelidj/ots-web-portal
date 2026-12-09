import { StatisticSerial } from '@portal/core/statistics/statistic-rules';
import { buildSummaryStatistics } from './summary-statistics';

const serials: StatisticSerial[] = [
  { serial: 'A', disposition: 'PASS', inspectionData: { od: '10' } },
  { serial: 'B', disposition: 'REWORK', inspectionData: { od: '20' } },
  { serial: 'C', disposition: 'PASS', inspectionData: { od: '30' } },
  { serial: 'D', disposition: null, inspectionData: {} },
];

const pass = [{ field: '$disposition', op: 'eq' as const, value: 'PASS' }];

describe('buildSummaryStatistics', () => {
  it('gives no card when the template defines no statistics', () => {
    expect(buildSummaryStatistics({ fields: [] }, serials)).toEqual([]);
    expect(buildSummaryStatistics(null, serials)).toEqual([]);
  });

  it('builds one labelled card per computed statistic', () => {
    const cards = buildSummaryStatistics(
      {
        fields: [
          { key: 'passed', label: 'Passed' },
          { key: 'passRate', label: 'Pass rate' },
          { key: 'avgOd', label: 'Average OD' },
        ],
        statistics: [
          {
            field: 'passed',
            aggregate: 'count',
            combinator: 'and',
            conditions: pass,
          },
          {
            field: 'passRate',
            aggregate: 'percent',
            combinator: 'and',
            conditions: pass,
          },
          {
            field: 'avgOd',
            aggregate: 'avg',
            of: 'od',
            combinator: 'and',
            conditions: [],
          },
        ],
      },
      serials,
    );
    expect(cards).toEqual([
      { key: 'passed', label: 'Passed', value: '2', hint: 'of 4 pipes' },
      {
        key: 'passRate',
        label: 'Pass rate',
        value: '50%',
        hint: '2 of 4 pipes',
      },
      { key: 'avgOd', label: 'Average OD', value: '20', hint: '' },
    ]);
  });

  it('skips a manual statistic and shows N/A when nothing can be summarised', () => {
    const cards = buildSummaryStatistics(
      {
        fields: [{ key: 'avgOd', label: 'Average OD' }],
        statistics: [
          {
            field: 'typed',
            aggregate: 'manual',
            combinator: 'and',
            conditions: [],
          },
          {
            field: 'avgOd',
            aggregate: 'avg',
            of: 'od',
            combinator: 'and',
            conditions: [],
          },
        ],
      },
      [],
    );
    expect(cards).toEqual([
      { key: 'avgOd', label: 'Average OD', value: 'N/A', hint: '' },
    ]);
  });
});
