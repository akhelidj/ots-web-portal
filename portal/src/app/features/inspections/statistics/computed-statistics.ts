import {
  LocalSerialNumber,
  ReportStatistic,
} from '@portal/core/offline/models/types';
import {
  resolveDisposition,
  TemplateFormDefinition,
} from '@portal/core/schemas/definition-to-form-schema';
import {
  evaluateStatistic,
  formatStatisticValue,
  MANUAL_AGGREGATE,
  StatisticSerial,
} from '../../../core/statistics/statistic-rules';

/** Id prefix of a computed statistic card (the stored free-entry ones use UUIDs). */
export const COMPUTED_STATISTIC_PREFIX = 'stat:';

/**
 * The report's statistics cards (ADR-0015): one per `statistic` header field of the
 * template, its value COMPUTED from the report's current serials and the serials that match
 * listed on the card — the same shape the free-entry statistics had, so the cards, the
 * customer Findings view and the serials modal consume both alike. Pure and cheap, so it
 * recomputes on every serial change, online or offline.
 */
export function computeStatistics(
  definition: TemplateFormDefinition | null | undefined,
  serials: readonly LocalSerialNumber[],
  headerData: Record<string, unknown> = {},
): ReportStatistic[] {
  const rules = definition?.statistics ?? [];
  if (rules.length === 0) return [];
  const rows: StatisticSerial[] = serials.map((sn) => ({
    serial: sn.value,
    disposition: resolveDisposition(sn.inspectionJson, definition),
    inspectionData: sn.inspectionJson,
  }));
  const labels = new Map(
    (definition?.fields ?? [])
      .filter((f) => (f.type as string) === 'statistic')
      .map((f) => [f.key, f.label]),
  );
  return rules.flatMap((rule) => {
    const label = labels.get(rule.field);
    if (label === undefined) return [];
    if (rule.aggregate === MANUAL_AGGREGATE) {
      const typed = headerData[rule.field];
      return [
        {
          id: `${COMPUTED_STATISTIC_PREFIX}${rule.field}`,
          label,
          value:
            typed === null || typed === undefined || String(typed).trim() === ''
              ? '-'
              : String(typed).trim(),
          serials: [],
          manualField: rule.field,
        },
      ];
    }
    const result = evaluateStatistic(rule, rows);
    return [
      {
        id: `${COMPUTED_STATISTIC_PREFIX}${rule.field}`,
        label,
        value: formatStatisticValue(rule, result.value) || '-',
        serials: result.matches,
      },
    ];
  });
}
