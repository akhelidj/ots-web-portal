import type {
  ConditionOp,
  StatisticAggregate,
  StatisticCondition,
  StatisticDefinition,
} from '@portal/core/statistics/statistic-rules';

/**
 * Editing state for ONE statistic rule in the wizard's Statistics step (ADR-0015). Plain
 * mutable objects bound with ngModel; converted to/from the stored `StatisticDefinition`
 * here so the component stays thin and the conversions are unit-testable.
 */
export interface ConditionDraft {
  field: string;
  op: ConditionOp;
  /** Compare against a typed value, or against another serial field. */
  rhs: 'value' | 'field';
  value: string;
  valueField: string;
  /** For `in`: the ticked options. */
  values: string[];
}

export interface StatisticDraft {
  aggregate: StatisticAggregate;
  /** The number field summarised by sum/avg/min/max. */
  of: string;
  combinator: 'and' | 'or';
  conditions: ConditionDraft[];
}

/** The serial fields a rule may read — derived from the Serial step's rows. */
export interface StatFieldInfo {
  key: string;
  label: string;
  type: string;
  options: string[];
}

export const AGGREGATE_OPTIONS: { value: StatisticAggregate; label: string }[] =
  [
    {
      value: 'countFields',
      label: 'Count of matching fields (one joint can count several)',
    },
    { value: 'count', label: 'Count of matching serials (joints)' },
    { value: 'percent', label: 'Percentage of all serials' },
    { value: 'sum', label: 'Sum of a number field' },
    { value: 'avg', label: 'Average of a number field' },
    { value: 'min', label: 'Smallest value of a number field' },
    { value: 'max', label: 'Largest value of a number field' },
    {
      value: 'manual',
      label: 'Entered manually (no conditions) — typed on the report',
    },
  ];

export const NUMERIC_AGGREGATE_VALUES = ['sum', 'avg', 'min', 'max'];

export const OP_LABELS: Record<ConditionOp, string> = {
  eq: 'is',
  ne: 'is not',
  gt: 'is greater than',
  gte: 'is at least',
  lt: 'is less than',
  lte: 'is at most',
  contains: 'contains',
  in: 'is one of',
  empty: 'is empty',
  notEmpty: 'is not empty',
};

/** Operators that may compare against another field instead of a typed value. */
const COMPARE_OPS: ReadonlySet<string> = new Set([
  'eq',
  'ne',
  'gt',
  'gte',
  'lt',
  'lte',
]);
const NUMERIC_OP_SET: ReadonlySet<string> = new Set(['gt', 'gte', 'lt', 'lte']);
const UNARY: ReadonlySet<string> = new Set(['empty', 'notEmpty']);

/** The operators that make sense for a field of this type (mirrors the server's checks). */
export function opsFor(type: string): ConditionOp[] {
  switch (type) {
    case 'select':
      return ['eq', 'ne', 'in'];
    case 'number':
      return ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'empty', 'notEmpty'];
    case 'boolean':
      return ['eq', 'ne'];
    case 'text':
      return ['eq', 'ne', 'contains', 'empty', 'notEmpty'];
    default:
      return ['eq', 'ne', 'empty', 'notEmpty'];
  }
}

export const isUnary = (op: string): boolean => UNARY.has(op);
export const canCompareToField = (op: string): boolean => COMPARE_OPS.has(op);

export function emptyDraft(): StatisticDraft {
  return {
    aggregate: 'countFields',
    of: '',
    combinator: 'and',
    conditions: [],
  };
}

export function newCondition(field?: StatFieldInfo): ConditionDraft {
  return {
    field: field?.key ?? '',
    op: (field && opsFor(field.type)[0]) || 'eq',
    rhs: 'value',
    value: '',
    valueField: '',
    values: [],
  };
}

/** The fields another field may be compared with: same kind, never the field itself. */
export function compareFieldChoices(
  cond: ConditionDraft,
  fields: StatFieldInfo[],
): StatFieldInfo[] {
  const left = fields.find((f) => f.key === cond.field);
  if (!left) return [];
  return fields.filter(
    (f) =>
      f.key !== left.key &&
      (NUMERIC_OP_SET.has(cond.op)
        ? f.type === 'number'
        : f.type === left.type),
  );
}

export function draftFromRule(rule: StatisticDefinition): StatisticDraft {
  return {
    aggregate: rule.aggregate,
    of: rule.of ?? '',
    combinator: rule.combinator,
    conditions: rule.conditions.map((c) => ({
      field: c.field,
      op: c.op,
      rhs: c.valueField ? 'field' : 'value',
      value: c.value ?? '',
      valueField: c.valueField ?? '',
      values: c.values ? [...c.values] : [],
    })),
  };
}

function conditionFromDraft(c: ConditionDraft): StatisticCondition {
  if (isUnary(c.op)) return { field: c.field, op: c.op };
  if (c.op === 'in') return { field: c.field, op: c.op, values: c.values };
  return c.rhs === 'field'
    ? { field: c.field, op: c.op, valueField: c.valueField }
    : { field: c.field, op: c.op, value: c.value.trim() };
}

export function ruleFromDraft(
  key: string,
  d: StatisticDraft,
): StatisticDefinition {
  return {
    field: key,
    aggregate: d.aggregate,
    ...(NUMERIC_AGGREGATE_VALUES.includes(d.aggregate) ? { of: d.of } : {}),
    combinator: d.combinator,
    // A manual statistic is typed, not computed: it carries no conditions.
    conditions:
      d.aggregate === 'manual' ? [] : d.conditions.map(conditionFromDraft),
  };
}

/** Is every part of the rule filled in against fields that still exist? */
export function draftComplete(
  d: StatisticDraft,
  fields: StatFieldInfo[],
): boolean {
  if (d.aggregate === 'manual') return true;
  const byKey = new Map(fields.map((f) => [f.key, f]));
  // Counting fields needs fields to count: at least one condition.
  if (d.aggregate === 'countFields' && d.conditions.length === 0) return false;
  if (NUMERIC_AGGREGATE_VALUES.includes(d.aggregate)) {
    if (byKey.get(d.of)?.type !== 'number') return false;
  }
  return d.conditions.every((c) => {
    const left = byKey.get(c.field);
    if (!left || !opsFor(left.type).includes(c.op)) return false;
    if (isUnary(c.op)) return true;
    if (c.op === 'in') return c.values.length > 0;
    if (c.rhs === 'field') return byKey.has(c.valueField);
    if (c.value.trim() === '') return false;
    if (left.type === 'number') return Number.isFinite(Number(c.value));
    return true;
  });
}

/** One-line plain-English summary, for the Review recap. */
export function describeDraft(
  d: StatisticDraft,
  fields: StatFieldInfo[],
): string {
  if (d.aggregate === 'manual') return 'Entered manually on the report';
  const label = (key: string) =>
    fields.find((f) => f.key === key)?.label || key || '(field?)';
  const agg = AGGREGATE_OPTIONS.find((a) => a.value === d.aggregate)?.label;
  const what = NUMERIC_AGGREGATE_VALUES.includes(d.aggregate)
    ? `${agg} (${label(d.of)})`
    : agg;
  if (d.conditions.length === 0) return `${what} — every serial`;
  const parts = d.conditions.map((c) => {
    const rhs = isUnary(c.op)
      ? ''
      : c.op === 'in'
        ? ` ${c.values.join(' / ')}`
        : c.rhs === 'field'
          ? ` ${label(c.valueField)}`
          : ` “${c.value}”`;
    return `${label(c.field)} ${OP_LABELS[c.op]}${rhs}`;
  });
  return `${what} — where ${parts.join(d.combinator === 'or' ? ' OR ' : ' AND ')}`;
}
