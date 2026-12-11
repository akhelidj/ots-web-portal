/**
 * An inventory tool's `number` holds ONE OR MORE batch / serial numbers separated by `;`
 * (e.g. `A123;B456`). Mirror of the API's `equipment/tool-numbers.ts` (no shared package,
 * ADR-0008): both sides read the list the same way.
 */

/** Separator between numbers inside a tool's `number`. */
export const TOOL_NUMBER_SEPARATOR = ';';

/** What a report holds when the inspector says no number applies. */
export const NOT_APPLICABLE = 'N/A';

/** Split a stored `number` into its trimmed, non-empty parts. */
export function splitToolNumbers(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .split(TOOL_NUMBER_SEPARATOR)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}
