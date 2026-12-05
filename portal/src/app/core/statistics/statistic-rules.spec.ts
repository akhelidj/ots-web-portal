import {
  evaluateStatistic,
  formatStatisticValue,
  StatisticDefinition,
  StatisticSerial,
} from './statistic-rules';
import * as vectors from './statistic-vectors.json';

/**
 * The vectors file is mirrored byte-for-byte in the portal
 * (`features/inspections/statistics/statistic-vectors.json`); both twins must satisfy it.
 */
describe('statistic rules — shared vectors', () => {
  const serials = vectors.serials as StatisticSerial[];
  for (const c of vectors.cases) {
    it(c.name, () => {
      const out = evaluateStatistic(c.rule as StatisticDefinition, serials);
      expect(out.value).toBe(c.expect.value);
      expect(out.matches).toEqual(c.expect.matches);
    });
  }

  it('an empty report counts 0 and has a 0% share', () => {
    const base = { field: 'x', combinator: 'and' as const, conditions: [] };
    expect(evaluateStatistic({ ...base, aggregate: 'count' }, []).value).toBe(
      0,
    );
    expect(evaluateStatistic({ ...base, aggregate: 'percent' }, []).value).toBe(
      0,
    );
  });

  it('a manual statistic computes nothing: its value is typed, not derived', () => {
    const out = evaluateStatistic(
      { field: 'x', aggregate: 'manual', combinator: 'and', conditions: [] },
      [{ serial: 'S1' }, { serial: 'S2' }],
    );
    expect(out).toEqual({ field: 'x', value: null, matches: [] });
  });

  it('formats values for display and export', () => {
    expect(formatStatisticValue({ aggregate: 'count' }, 3)).toBe('3');
    expect(formatStatisticValue({ aggregate: 'count' }, 0)).toBe('0');
    expect(formatStatisticValue({ aggregate: 'percent' }, 33.3)).toBe('33.3%');
    expect(formatStatisticValue({ aggregate: 'avg' }, null)).toBe('');
  });
});
