import { SerialDisposition } from '@prisma/client';
import {
  CONDITION_OPS,
  DISPOSITION_FIELD,
  FIELD_COUNT_AGGREGATE,
  MANUAL_AGGREGATE,
  NUMERIC_AGGREGATES,
  NUMERIC_OPS,
  STATISTIC_AGGREGATES,
  StatisticCondition,
  UNARY_OPS,
} from '../statistics/statistic-rules';
import { CandidateDefinition } from './definition-authoring.types';

type Outcome = { ok: true } | { ok: false; check: string; reason: string };

/** At most this many statistics per template, and conditions per statistic. */
export const MAX_STATISTICS = 30;
export const MAX_CONDITIONS = 20;
const MAX_VALUE_LENGTH = 120;

const fail = (reason: string): Outcome => ({
  ok: false,
  check: 'statistics',
  reason,
});

/**
 * Write-time check of the template's statistics (ADR-0015). Every `statistic` header field
 * needs exactly one rule and every rule exactly one field; a rule may only read item
 * fields (or the disposition) the template really has, with an operator and value that fit
 * the field's type. Runs only on save — a stored definition is never re-validated on read.
 */
export function validateStatistics(candidate: CandidateDefinition): Outcome {
  const rules = candidate.statistics ?? [];
  const statFields = candidate.fields.filter((f) => f.type === 'statistic');

  for (const f of statFields) {
    if (f.scope !== 'header') {
      return fail(`Statistic field "${f.key}" must be a header field.`);
    }
    if (f.role !== undefined || f.required || f.options !== undefined) {
      return fail(
        `Statistic field "${f.key}" is computed: it cannot carry a role, be required or have options.`,
      );
    }
  }

  if (!Array.isArray(rules)) {
    return fail('`statistics` must be an array.');
  }
  if (rules.length > MAX_STATISTICS) {
    return fail(`At most ${MAX_STATISTICS} statistics are supported.`);
  }

  const statKeys = new Set(statFields.map((f) => f.key));
  const ruleKeys = new Set<string>();
  for (const r of rules) {
    if (!r || typeof r.field !== 'string' || !statKeys.has(r.field)) {
      return fail(
        `A statistic rule names "${String(r?.field)}", which is not a statistic field of this template.`,
      );
    }
    if (ruleKeys.has(r.field)) {
      return fail(`Statistic "${r.field}" has more than one rule.`);
    }
    ruleKeys.add(r.field);
  }
  const unruled = [...statKeys].filter((k) => !ruleKeys.has(k));
  if (unruled.length > 0) {
    return fail(
      `Every statistic field needs a rule. Missing: ${unruled.join(', ')}.`,
    );
  }

  const { readable, typeOf } = conditionContext(candidate);

  for (const r of rules) {
    const label = `Statistic "${r.field}"`;
    if (!(STATISTIC_AGGREGATES as readonly string[]).includes(r.aggregate)) {
      return fail(
        `${label} has unknown aggregate "${String(r.aggregate)}". Allowed: ${STATISTIC_AGGREGATES.join(', ')}.`,
      );
    }
    if (NUMERIC_AGGREGATES.has(r.aggregate)) {
      if (!r.of || !readable(r.of) || typeOf(r.of) !== 'number') {
        return fail(
          `${label} (${r.aggregate}) must name a number item field in "of".`,
        );
      }
    } else if (r.of !== undefined) {
      return fail(`${label} (${r.aggregate}) cannot name a field in "of".`);
    }
    if (r.aggregate === MANUAL_AGGREGATE && r.conditions?.length > 0) {
      return fail(
        `${label} is entered by hand in the report header, so it cannot have conditions.`,
      );
    }
    if (r.aggregate === FIELD_COUNT_AGGREGATE && r.conditions.length === 0) {
      return fail(
        `${label} counts the fields its conditions are on, so it needs at least one condition.`,
      );
    }
    const checked = validateConditions(
      candidate,
      label,
      'statistics',
      r.combinator,
      r.conditions,
    );
    if (!checked.ok) return checked;
  }

  return { ok: true };
}

/** The serial fields a condition may read, and what kind each is (shared by every rule type). */
function conditionContext(candidate: CandidateDefinition) {
  const items = new Map(
    candidate.fields
      .filter((f) => f.scope === 'item' && f.role !== 'serialNumber')
      .map((f) => [f.key, f]),
  );
  // The disposition is only readable when the template designates where it lives.
  const hasDisposition = candidate.disposition !== undefined;
  const readable = (key: string): boolean => {
    if (key === DISPOSITION_FIELD && hasDisposition) return true;
    const item = items.get(key);
    return (
      item !== undefined &&
      !['signature', 'object-list', 'statistic'].includes(item.type)
    );
  };
  const typeOf = (key: string): string =>
    key === DISPOSITION_FIELD ? 'select' : (items.get(key)?.type ?? 'text');
  const optionsOf = (key: string): string[] | undefined =>
    key === DISPOSITION_FIELD
      ? Object.values(SerialDisposition)
      : items.get(key)?.options;
  return { readable, typeOf, optionsOf };
}

/**
 * Check one condition list (combinator + conditions) against the template's serial fields.
 * The ONE condition grammar shared by statistics (ADR-0015) and the follow-up report
 * trigger (ADR-0017). `label` prefixes every message; `check` names the failing check.
 */
export function validateConditions(
  candidate: CandidateDefinition,
  label: string,
  check: string,
  combinator: unknown,
  conditions: unknown,
): Outcome {
  const { readable, typeOf, optionsOf } = conditionContext(candidate);
  const fail = (reason: string): Outcome => ({ ok: false, check, reason });
  if (combinator !== 'and' && combinator !== 'or') {
    return fail(`${label} must combine its conditions with "and" or "or".`);
  }
  if (!Array.isArray(conditions) || conditions.length > MAX_CONDITIONS) {
    return fail(
      `${label} needs a list of at most ${MAX_CONDITIONS} conditions.`,
    );
  }

  for (const c of conditions as StatisticCondition[]) {
    if (!c || typeof c.field !== 'string' || !readable(c.field)) {
      return fail(
        `${label} tests "${String(c?.field)}", which is not a serial field of this template.`,
      );
    }
    if (!(CONDITION_OPS as readonly string[]).includes(c.op)) {
      return fail(
        `${label} uses unknown operator "${String(c.op)}". Allowed: ${CONDITION_OPS.join(', ')}.`,
      );
    }
    const ftype = typeOf(c.field);
    if (NUMERIC_OPS.has(c.op) && ftype !== 'number') {
      return fail(
        `${label}: "${c.op}" needs a number field; "${c.field}" is ${ftype}.`,
      );
    }
    if (c.op === 'contains' && ftype !== 'text') {
      return fail(
        `${label}: "contains" needs a text field; "${c.field}" is ${ftype}.`,
      );
    }

    if (UNARY_OPS.has(c.op)) {
      if (
        c.value !== undefined ||
        c.values !== undefined ||
        c.valueField !== undefined
      ) {
        return fail(`${label}: "${c.op}" takes no value.`);
      }
      continue;
    }
    if (c.op === 'in') {
      if (
        !Array.isArray(c.values) ||
        c.values.length === 0 ||
        c.values.some(
          (v) =>
            typeof v !== 'string' || v === '' || v.length > MAX_VALUE_LENGTH,
        ) ||
        c.value !== undefined ||
        c.valueField !== undefined
      ) {
        return fail(`${label}: "in" needs a non-empty list of values.`);
      }
      const opts = optionsOf(c.field);
      if (opts && c.values.some((v) => !opts.includes(v))) {
        return fail(
          `${label}: every value tested on "${c.field}" must be one of its options (${opts.join(', ')}).`,
        );
      }
      continue;
    }

    // Comparison ops: exactly one right-hand side — a literal OR another serial field.
    const hasValue = c.value !== undefined;
    const hasField = c.valueField !== undefined;
    if (hasValue === hasField || c.values !== undefined) {
      return fail(
        `${label}: "${c.op}" on "${c.field}" needs exactly one of a value or another field.`,
      );
    }
    if (c.valueField !== undefined) {
      if (!readable(c.valueField)) {
        return fail(
          `${label} compares with "${c.valueField}", which is not a serial field of this template.`,
        );
      }
      if (NUMERIC_OPS.has(c.op) && typeOf(c.valueField) !== 'number') {
        return fail(`${label}: "${c.op}" needs number fields on both sides.`);
      }
      continue;
    }
    if (
      typeof c.value !== 'string' ||
      c.value === '' ||
      c.value.length > MAX_VALUE_LENGTH
    ) {
      return fail(`${label}: the value tested on "${c.field}" is invalid.`);
    }
    if (NUMERIC_OPS.has(c.op) && !Number.isFinite(Number(c.value))) {
      return fail(`${label}: "${c.value}" is not a number.`);
    }
    if (ftype === 'number' && !Number.isFinite(Number(c.value))) {
      return fail(`${label}: "${c.value}" is not a number.`);
    }
    if (ftype === 'boolean' && c.value !== 'true' && c.value !== 'false') {
      return fail(
        `${label}: "${c.field}" is yes/no; test it against true or false.`,
      );
    }
    if (ftype === 'select') {
      const opts = optionsOf(c.field);
      if (opts && !opts.includes(c.value)) {
        return fail(
          `${label}: "${c.value}" is not one of the options of "${c.field}" (${opts.join(', ')}).`,
        );
      }
    }
  }

  return { ok: true };
}
