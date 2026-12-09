import {
  evaluateStatistic,
  formatStatisticValue,
  MANUAL_AGGREGATE,
  StatisticDefinition,
  StatisticSerial,
} from '@portal/core/statistics/statistic-rules';

/** One Summary card for a statistic the template defines. */
export interface SummaryStatistic {
  key: string;
  label: string;
  value: string;
  /** How the figure is built from the pipes, when that helps reading it. */
  hint: string;
}

/** The slice of a template definition the cards are built from. */
export interface StatisticsDefinitionView {
  fields?: { key: string; label: string }[];
  statistics?: StatisticDefinition[];
}

/**
 * The cards for the statistics a template defines, computed from the report's pipes with
 * the same evaluator the export uses. A template without statistics gives no card; a
 * statistic typed by hand (manual) is not computed, so it gets none either.
 */
export function buildSummaryStatistics(
  definition: StatisticsDefinitionView | null | undefined,
  serials: readonly StatisticSerial[],
): SummaryStatistic[] {
  const rules = (definition?.statistics ?? []).filter(
    (r) => r.aggregate !== MANUAL_AGGREGATE,
  );
  return rules.map((rule) => {
    const result = evaluateStatistic(rule, serials);
    const label =
      definition?.fields?.find((f) => f.key === rule.field)?.label ??
      rule.field;
    const total = serials.length;
    let hint = '';
    if (rule.aggregate === 'percent') {
      hint = `${result.matches.length} of ${total} pipes`;
    } else if (rule.aggregate === 'count') {
      hint = `of ${total} pipes`;
    }
    return {
      key: rule.field,
      label,
      value: formatStatisticValue(rule, result.value) || 'N/A',
      hint,
    };
  });
}
