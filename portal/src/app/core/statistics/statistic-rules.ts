/**
 * Template-defined report statistics (ADR-0015): which serials a statistic concerns and how they
 * are summarised. Pure. This is the portal half of a deliberate duplicate of the API's
 * `statistic-rules.ts`; both run the same vectors (`statistic-vectors.json`) so they cannot drift.
 */

/** The pseudo-field that reads a serial's disposition (the `SerialDisposition` column). */
export const DISPOSITION_FIELD = '$disposition';

export const STATISTIC_AGGREGATES = [
  'count',
  'countFields',
  'manual',
  'percent',
  'sum',
  'avg',
  'min',
  'max',
] as const;
export type StatisticAggregate = (typeof STATISTIC_AGGREGATES)[number];

export const CONDITION_OPS = [
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'in',
  'empty',
  'notEmpty',
] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

/**
 * One test on a serial: `<field> <op> <literal | another serial field>`.
 * `field` / `valueField` are item-field keys (or {@link DISPOSITION_FIELD}).
 * `in` takes `values`; the comparison ops take exactly one of `value` / `valueField`.
 */
export interface StatisticCondition {
  field: string;
  op: ConditionOp;
  value?: string;
  values?: string[];
  valueField?: string;
}

/**
 * The fallback for a figure no rule can express: nothing is computed, the value is typed into
 * the report's header (like any metadata field). A manual rule carries no conditions.
 */
export const MANUAL_AGGREGATE = 'manual';

export interface StatisticDefinition {
  /** Key of the header field (type `statistic`) this rule belongs to. */
  field: string;
  aggregate: StatisticAggregate;
  /** The numeric item field summarised — required for sum/avg/min/max, forbidden otherwise. */
  of?: string;
  combinator: 'and' | 'or';
  /** No conditions → every serial matches. */
  conditions: StatisticCondition[];
}

/** The slice of a serial a rule reads. */
export interface StatisticSerial {
  serial: string;
  disposition?: string | null;
  inspectionData?: unknown;
}

export interface StatisticResult {
  field: string;
  /** `null` when there is nothing to summarise (avg/min/max over no values). */
  value: number | null;
  /** Serial numbers of the matching serials, in input order. */
  matches: string[];
}

function walk(obj: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (acc, p) =>
        acc == null ? undefined : (acc as Record<string, unknown>)[p],
      obj,
    );
}

function read(serial: StatisticSerial, key: string): unknown {
  return key === DISPOSITION_FIELD
    ? serial.disposition
    : walk(serial.inspectionData, key);
}

/** Text form used for equality: trimmed; booleans as 'true'/'false'; nullish as ''. */
function text(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

function num(v: unknown): number | null {
  const s = text(v);
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function test(c: StatisticCondition, serial: StatisticSerial): boolean {
  const left = read(serial, c.field);
  switch (c.op) {
    case 'empty':
      return text(left) === '';
    case 'notEmpty':
      return text(left) !== '';
    case 'in':
      return (c.values ?? []).map(text).includes(text(left));
    default:
  }
  const right = c.valueField ? read(serial, c.valueField) : c.value;
  switch (c.op) {
    case 'eq':
      return text(left) === text(right);
    case 'ne':
      return text(left) !== text(right);
    case 'contains': {
      const needle = text(right).toLowerCase();
      return needle !== '' && text(left).toLowerCase().includes(needle);
    }
    default: {
      const a = num(left);
      const b = num(right);
      if (a === null || b === null) return false;
      if (c.op === 'gt') return a > b;
      if (c.op === 'gte') return a >= b;
      if (c.op === 'lt') return a < b;
      return a <= b; // lte
    }
  }
}

/** Does this serial satisfy the rule's conditions? (No conditions → yes.) */
export function serialMatches(
  rule: Pick<StatisticDefinition, 'combinator' | 'conditions'>,
  serial: StatisticSerial,
): boolean {
  if (rule.conditions.length === 0) return true;
  return rule.combinator === 'or'
    ? rule.conditions.some((c) => test(c, serial))
    : rule.conditions.every((c) => test(c, serial));
}

/** The distinct fields a rule's conditions are on (a field named twice counts once). */
export function conditionFields(
  rule: Pick<StatisticDefinition, 'conditions'>,
): string[] {
  return [...new Set(rule.conditions.map((c) => c.field))];
}

/**
 * How many of the rule's distinct fields this serial satisfies. AND: all of them or none (the
 * serial must match as a whole). OR: each field counts once if any condition on it holds.
 * This is what makes "connections rejected" work when one joint has a box AND a pin
 * connection: the statistic follows the FIELDS, not the number of serials or conditions.
 */
function fieldHits(
  rule: Pick<StatisticDefinition, 'combinator' | 'conditions'>,
  serial: StatisticSerial,
): number {
  const fields = conditionFields(rule);
  if (rule.combinator === 'and') {
    return serialMatches(rule, serial) ? fields.length : 0;
  }
  return fields.filter((f) =>
    rule.conditions.some((c) => c.field === f && test(c, serial)),
  ).length;
}

/** Evaluate one statistic over a report's serials. */
export function evaluateStatistic(
  rule: StatisticDefinition,
  serials: readonly StatisticSerial[],
): StatisticResult {
  const matched = serials.filter((s) => serialMatches(rule, s));
  const matches = matched.map((s) => s.serial);
  let value: number | null;
  switch (rule.aggregate) {
    case 'count':
      value = matched.length;
      break;
    case 'manual':
      return { field: rule.field, value: null, matches: [] };
    case 'countFields':
      value = serials.reduce((sum, s) => sum + fieldHits(rule, s), 0);
      break;
    case 'percent':
      value =
        serials.length === 0
          ? 0
          : Math.round((matched.length / serials.length) * 1000) / 10;
      break;
    default: {
      const nums = matched
        .map((s) => num(read(s, rule.of ?? '')))
        .filter((n): n is number => n !== null);
      if (rule.aggregate === 'sum') {
        value = nums.reduce((a, b) => a + b, 0);
      } else if (nums.length === 0) {
        value = null;
      } else if (rule.aggregate === 'avg') {
        value = nums.reduce((a, b) => a + b, 0) / nums.length;
      } else if (rule.aggregate === 'min') {
        value = Math.min(...nums);
      } else {
        value = Math.max(...nums);
      }
    }
  }
  if (value !== null) value = Math.round(value * 100) / 100;
  return { field: rule.field, value, matches };
}

/** Display/export text: up to 2 decimals, `''` when there is no value, `%` for percent. */
export function formatStatisticValue(
  rule: Pick<StatisticDefinition, 'aggregate'>,
  value: number | null,
): string {
  if (value === null) return '';
  return rule.aggregate === 'percent' ? `${value}%` : String(value);
}
