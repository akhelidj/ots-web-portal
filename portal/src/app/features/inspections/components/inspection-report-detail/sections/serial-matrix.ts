import { LocalSerialNumber } from '@portal/core/offline/models/types';
import { SectionSchema } from '@portal/core/schemas/form-schema.types';
import {
  serialReworkLabel,
  TemplateFormDefinition,
} from '@portal/core/schemas/definition-to-form-schema';

/**
 * Shared, definition-driven serial-matrix derivation.
 *
 * The ops serials table and the customer serials table render the SAME data
 * with different chrome, but the logic that turns a template definition + a
 * serial's `inspectionJson` into columns and cell text is identical. Keeping
 * two copies is the same lockstep hazard the duplicated `definitionToFormSchema`
 * call sites already carry — so the derivation lives here once and both tables
 * import it. Presentation (sticky headers, editing affordances, badges) stays in
 * each component's own template; only the extraction is shared.
 */

/**
 * One rendered matrix column, derived from a definition section's fields — never
 * hardcoded. A `range` column collapses an adjacent `<base>Min` / `<base>Max`
 * field pair into a single composed cell (schema-key driven, not a positional
 * special-case); every other field is its own `text` or `bool` column.
 */
export interface SerialTableColumn {
  id: string;
  label: string;
  kind: 'text' | 'bool' | 'range';
  /** Dotted field key for text/bool cells (e.g. `box.minOD`, `remarks`). */
  fieldKey: string;
  /** Range-pair keys (set only when kind === 'range'). */
  minKey?: string;
  maxKey?: string;
  /** Last column of its section → draw the group divider on its right edge. */
  isSectionEnd: boolean;
  /** The field's declared input type and choices — set on every non-range column; the
   *  editable grid reads them to pick an editor and to coerce typed / pasted text. */
  inputType?: string;
  options?: string[];
}

/** A definition section rendered as a colspan group band + its columns. */
export interface SerialTableColumnGroup {
  key: string;
  title: string;
  columns: SerialTableColumn[];
}

/**
 * Build the column-group model from a report's item-scope form sections (as
 * produced by `definitionToFormSchema`). Empty sections → no matrix columns.
 */
export function buildSerialColumnGroups(
  sections: SectionSchema[],
  opts: { splitRanges?: boolean } = {},
): SerialTableColumnGroup[] {
  const groups: SerialTableColumnGroup[] = [];

  for (const section of sections) {
    const columns: SerialTableColumn[] = [];
    const fields = section.fields;

    for (let i = 0; i < fields.length; i++) {
      const field = fields[i];
      if (!field) continue;

      const leaf = leafOf(field.key);
      // Adjacent `<base>Min` / `<base>Max` → one range column, consuming the Max.
      if (!opts.splitRanges && leaf.endsWith('Min')) {
        const base = leaf.slice(0, -3);
        const next = fields[i + 1];
        // Both the keys AND the labels must read as a Min/Max pair, so an author's
        // coincidentally-named fields (e.g. `lengthMin` labelled "Shortest") keep their own
        // columns exactly as defined.
        if (
          next &&
          leafOf(next.key) === `${base}Max` &&
          /\bMin$/i.test(field.label.trim()) &&
          /\bMax$/i.test(next.label.trim())
        ) {
          columns.push({
            id: `${field.key}|${next.key}`,
            label: field.label.replace(/\s*Min$/i, ''),
            kind: 'range',
            fieldKey: field.key,
            minKey: field.key,
            maxKey: next.key,
            isSectionEnd: false,
          });
          i++;
          continue;
        }
      }

      columns.push({
        id: field.key,
        label: field.label,
        kind: field.inputType === 'boolean' ? 'bool' : 'text',
        fieldKey: field.key,
        isSectionEnd: false,
        inputType: field.inputType,
        ...(field.options ? { options: field.options } : {}),
      });
    }

    const last = columns[columns.length - 1];
    if (last) {
      last.isSectionEnd = true;
      groups.push({ key: section.key, title: section.title, columns });
    }
  }

  return groups;
}

/**
 * Render one matrix cell, dispatching on the column kind derived from the schema
 * (declared type / range-pair keys) — never on a hardcoded position.
 */
export function getSerialCellText(
  sn: LocalSerialNumber,
  col: SerialTableColumn,
): string {
  switch (col.kind) {
    case 'range':
      return getRangeByKey(
        sn,
        col.minKey ?? col.fieldKey,
        col.maxKey ?? col.fieldKey,
      );
    case 'bool':
      return getBooleanLabelByKey(sn, col.fieldKey);
    default: {
      const text = getFieldTextByKey(sn, col.fieldKey);
      // A picture's value is its id; the table only says one is there.
      return col.inputType === 'image' && text !== '-' ? 'Picture' : text;
    }
  }
}

/**
 * The badge a serial's result column shows: only a serial flagged by the template's
 * rework trigger rule carries one (its child type, e.g. `'Rework'`); every other serial
 * — including one with no disposition at all — shows nothing.
 */
export function serialReworkFlag(
  sn: LocalSerialNumber,
  definition: TemplateFormDefinition | null | undefined,
): string | null {
  return serialReworkLabel(sn.inspectionJson ?? null, definition);
}

function leafOf(key: string): string {
  const idx = key.lastIndexOf('.');
  return idx === -1 ? key : key.slice(idx + 1);
}

/**
 * Nested lookup by dotted field key (`box.minOD`) or bare key (`remarks`),
 * matching how the drawer form stores values into `inspectionJson`.
 */
function valueByKey(sn: LocalSerialNumber, key: string): unknown {
  if (!sn.inspectionJson) return undefined;
  let current: unknown = sn.inspectionJson;
  for (const part of key.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[part];
    if (current === undefined) return undefined;
  }
  return current;
}

function getFieldTextByKey(sn: LocalSerialNumber, key: string): string {
  const value = valueByKey(sn, key);
  return value === undefined || value === null || value === ''
    ? '-'
    : String(value);
}

/** Yes or No, as the editable grid shows it, so a value reads the same in every status. */
function getBooleanLabelByKey(sn: LocalSerialNumber, key: string): string {
  const value = valueByKey(sn, key);
  if (value === undefined || value === null || value === '') return '-';
  return value === true || value === 'true' ? 'Yes' : 'No';
}

function getRangeByKey(
  sn: LocalSerialNumber,
  minKey: string,
  maxKey: string,
): string {
  const min = valueByKey(sn, minKey);
  const max = valueByKey(sn, maxKey);
  if (min === undefined || min === null || min === '') return '-';
  return `${String(min)} - ${String(max ?? '')}`.trim();
}
