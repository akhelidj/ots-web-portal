/**
 * What the Define-Template wizard calls each field type, for people who don't know the
 * technical names. DISPLAY ONLY — the stored/wire values (`select`, `object-list`, …) never
 * change, so nothing here touches the API or existing definitions.
 */
export const FIELD_TYPE_LABELS: Record<string, string> = {
  text: 'Text',
  number: 'Number',
  boolean: 'Yes / No',
  select: 'Choice from a list',
  date: 'Date',
  image: 'Picture',
  'object-list': 'List of tools',
  signature: 'Customer signature',
  statistic: 'Statistic',
};

/** One-line explanation shown beside / under a type, for the same audience. */
export const FIELD_TYPE_HINTS: Record<string, string> = {
  text: 'Any words or letters',
  number: 'A figure you can measure or count',
  boolean: 'A simple yes or no answer',
  select: 'Pick one answer from choices you list',
  date: 'A calendar date',
  image: 'A photo added in the report, placed in the token cell',
  'object-list': 'One piece of equipment, chosen by its serial or batch number',
  signature: 'Signed by the customer once the report is approved',
  statistic: 'A figure worked out automatically from the serials',
};

/** Friendly name for a field type (falls back to the raw value for an unknown one). */
export function fieldTypeLabel(type: string): string {
  return FIELD_TYPE_LABELS[type] ?? type;
}

/** Friendly names for the child report types a rework rule may raise. */
export const CHILD_REPORT_TYPE_LABELS: Record<string, string> = {
  REWORK: 'Rework report',
  SCRAP: 'Scrap report',
  HOLD: 'Hold report',
};

export function childReportTypeLabel(type: string): string {
  return CHILD_REPORT_TYPE_LABELS[type] ?? type;
}
