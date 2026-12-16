import {
  FormSchema,
  FieldSchema,
  SectionSchema,
  FieldInputType,
  FieldRole,
} from './form-schema.types';
import { serialMatches } from '@portal/core/statistics/statistic-rules';
import type {
  StatisticCondition,
  StatisticDefinition,
} from '@portal/core/statistics/statistic-rules';

/**
 * A resolved value for a system-owned (roled) header field, derived once in the detail
 * component and passed down to the read-only header surfaces. `value` is display-ready;
 * when `pending` (not inspected/approved yet) the surfaces show `pendingLabel` instead of
 * a blank/error, and `source` is the one-line explanation of where the value comes from.
 */
export interface SystemRoleValue {
  value: string;
  pending: boolean;
  pendingLabel: string;
  source: string;
}

/** Derived values for the roled header fields present in a definition, keyed by role. */
export type SystemRoleValues = Partial<Record<FieldRole, SystemRoleValue>>;

/** The part of a template definition the portal reads. */
export interface DefinitionField {
  key: string;
  label: string;
  type: FieldInputType;
  required: boolean;
  scope: 'header' | 'item';
  region?: string;
  options?: string[];
  section?: string;
  /**
   * System role (header scope only) — mirrors the API. A roled field is system-owned and
   * NOT user-writable: the header-edit form builds no control for it, and both header
   * surfaces render a read-only "System" row showing the derived value.
   */
  role?: FieldRole;
  /** `object-list` only: the inventory equipment (by name) the token stands for. */
  tool?: string;
}

export interface DefinitionSection {
  key: string;
  title: string;
}

/** Only presence matters: no region means a flat template. */
export interface DefinitionRegion {
  id: string;
  marker?: string;
}

export interface TemplateFormDefinition {
  templateKey: string;
  templateVersion: number;
  sections?: DefinitionSection[];
  /** Absent is treated as a region template. */
  regions?: DefinitionRegion[];
  fields: DefinitionField[];
  /** Template rules — only the `upsertChildReport` (rework trigger) rule is read here. */
  rules?: unknown[];
  /**
   * One rule per `statistic` header field (ADR-0015): how that field's value is COMPUTED
   * from the report's serials. Absent -> the template defines no statistics.
   */
  statistics?: StatisticDefinition[];
  /**
   * Where a serial's disposition lives, mirrored from the backend definition and the
   * server approval gate. `source` is an ordered first-truthy coalesce of dotted paths
   * into a serial's inspection data (one path per real template — drill-pipe's is
   * `body.emiResult`). `requiredForApproval` gates whether an absent disposition blocks
   * approval. Absent block → the template has no disposition (nothing to read, not
   * required). Read it through `resolveDisposition` so every client surface — validation,
   * the serial tables — resolves disposition identically to the gate.
   */
  disposition?: {
    source?: string[];
    requiredForApproval?: boolean;
  };
}

/** Dotted-path walk with the same falsy-node short-circuit as the server gate's `walk`. */
function walkPath(data: unknown, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (acc, part) => (acc ? (acc as Record<string, unknown>)[part] : acc),
      data,
    );
}

/**
 * The ONE disposition resolver every portal surface shares — the client mirror of the
 * server's `resolveDisposition` (approval-gate.ts). Resolves a serial's disposition from
 * wherever the template definition declares (`disposition.source`, first-truthy coalesce),
 * never a hardcoded field. Returns `null` when nothing is declared or resolves; callers
 * decide what that means (a required-but-absent disposition is a blocker only when
 * `dispositionRequired` is true, matching the gate).
 */
export function resolveDisposition(
  data: unknown,
  definition: TemplateFormDefinition | null | undefined,
): string | null {
  const sources = definition?.disposition?.source ?? [];
  for (const path of sources) {
    const value = walkPath(data, path);
    if (value) return String(value);
  }
  return null;
}

/**
 * The rework-trigger rule's flag for a serial: returns the rule's child type label
 * (e.g. `'Rework'`) when the serial matches the template's `upsertChildReport` rule —
 * the same match the server uses to put it in the child report — else `null`. The trigger
 * is either the original strict `field === value`, or a condition list (ADR-0010) judged by
 * the shared statistics evaluator. A serial that matches neither is `null`.
 */
export function serialReworkLabel(
  data: unknown,
  definition: TemplateFormDefinition | null | undefined,
  disposition?: string | null,
): string | null {
  for (const raw of definition?.rules ?? []) {
    const rule = raw as {
      when?: {
        field?: string;
        value?: unknown;
        combinator?: 'and' | 'or';
        conditions?: StatisticCondition[];
      };
      then?: { action?: string; childType?: string };
    };
    if (rule?.then?.action !== 'upsertChildReport' || !rule.when) continue;
    const when = rule.when;
    const matches = when.conditions
      ? when.combinator !== undefined &&
        serialMatches(
          { combinator: when.combinator, conditions: when.conditions },
          { serial: '', disposition, inspectionData: data },
        )
      : !!when.field && walkPath(data, when.field) === when.value;
    if (!matches) continue;
    const t = rule.then.childType ?? 'REWORK';
    return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  }
  return null;
}

/** Whether the template requires a disposition for approval — mirrors the server gate. */
export function dispositionRequired(
  definition: TemplateFormDefinition | null | undefined,
): boolean {
  return definition?.disposition?.requiredForApproval === true;
}

/** Which scope's fields the adapter emits. Absent → the default item/flat behavior. */
export interface DefinitionToFormSchemaOptions {
  /**
   * `'header'` → emit the HEADER-scope slice (the Specs tab). Absent/`'item'` → the
   * original item/flat behavior (the serial-drawer form), unchanged.
   */
  scope?: 'item' | 'header';
}

/**
 * Turns a definition into the FormSchema the reactive form consumes.
 * - `scope: 'header'`: the header fields.
 * - Default, flat template (`regions.length === 0`): every field.
 * - Default, region template: item fields only.
 * Fields are grouped by `section`; fields without a section are kept (region templates included).
 */
export function definitionToFormSchema(
  definition: TemplateFormDefinition,
  options: DefinitionToFormSchemaOptions = {},
): FormSchema {
  const headerMode = options.scope === 'header';
  const isFlat =
    !headerMode &&
    Array.isArray(definition.regions) &&
    definition.regions.length === 0;

  const formFields = (
    headerMode
      ? definition.fields.filter((f) => f.scope === 'header')
      : isFlat
        ? definition.fields
        : definition.fields.filter((f) => f.scope === 'item')
  )
    // The `serialNumber`-roled field marks the serial's own token (the region marker), not
    // a describable value — it is the row's identity, never an input. Filter it out of
    // every form slice so it can't render as an editable serial field. Header/flat slices
    // can't reach it (it is item-scope), but the filter keeps the guarantee explicit and
    // total. Role-less definitions (incl. drill pipe) are unaffected — golden unchanged.
    .filter((f) => f.role !== 'serialNumber')
    // A `signature` field marks where a signer's picture lands at export; it is provided by
    // the customer (post-approval) or applied from the supervisor's account, never typed into
    // a form. Excluded from every slice so it can't render as an input or gate submission.
    .filter((f) => (f.type as string) !== 'signature')
    // A `statistic` field is COMPUTED from the serials (ADR-0015) and shown as a card, never
    // an input. Excluded from every slice so it can't render in a form or gate submission.
    .filter((f) => (f.type as string) !== 'statistic');

  const bySection = new Map<string, FieldSchema[]>();
  for (const f of formFields) {
    const sectionKey = f.section ?? '';
    const fields = bySection.get(sectionKey) ?? [];
    const field: FieldSchema = {
      key: f.key,
      label: f.label,
      inputType: f.type as FieldInputType,
      required: f.required,
    };
    if (f.options) {
      field.options = f.options;
    }
    // Carried only when present, mirroring `options` — so a role-less definition (every
    // existing template, incl. drill pipe) produces the byte-identical golden schema.
    if (f.role) {
      field.role = f.role;
    }
    // Same rule for the bound equipment: only an object-list that names one carries it.
    if (f.type === 'object-list' && f.tool) {
      field.tool = f.tool;
    }
    fields.push(field);
    bySection.set(sectionKey, fields);
  }

  const orderedSectionKeys = (definition.sections ?? []).map((s) => s.key);
  const titleByKey = new Map(
    (definition.sections ?? []).map((s) => [s.key, s.title]),
  );

  const declaredKeys = orderedSectionKeys.filter((key) => bySection.has(key));
  // Fields without a declared section are still rendered.
  const leftoverKeys = [...bySection.keys()].filter(
    (key) => !orderedSectionKeys.includes(key),
  );

  const sections: SectionSchema[] = [...declaredKeys, ...leftoverKeys].map(
    (key) => ({
      key,
      // Declared sections keep their title. A leftover group keyed by '' (fields with no
      // `section`) has no declared title — fall back to a neutral heading instead of an
      // empty bar. A leftover with a non-empty key (a section a field names but that
      // `sections` never declares) still titles by its key, as before.
      title: titleByKey.get(key) ?? (key || 'Details'),
      fields: bySection.get(key) ?? [],
    }),
  );

  return {
    templateKey: definition.templateKey,
    templateVersion: definition.templateVersion,
    sections,
  };
}
