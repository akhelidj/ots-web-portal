/**
 * An inventory tool's `number` holds ONE OR MORE batch / serial numbers, separated by `;`
 * (e.g. `A123;B456`). These helpers are the single place that reads and writes that list, so
 * the Equipment page, the report check and the specs dropdown never disagree on the format.
 */

/** Separator between numbers inside a tool's `number`. */
export const TOOL_NUMBER_SEPARATOR = ';';

/** What a report holds when the inspector says no number applies. Always allowed. */
export const NOT_APPLICABLE = 'N/A';

/** Split a stored `number` into its trimmed, non-empty parts (order kept, duplicates kept). */
export function splitToolNumbers(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(TOOL_NUMBER_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

/**
 * Canonical form of what an admin typed: parts trimmed, empties and duplicates dropped,
 * joined by `;`. `"A1 ; B2;;A1"` becomes `"A1;B2"`, and a single number is unchanged.
 */
export function normalizeToolNumbers(raw: string | null | undefined): string {
  return [...new Set(splitToolNumbers(raw))].join(TOOL_NUMBER_SEPARATOR);
}
