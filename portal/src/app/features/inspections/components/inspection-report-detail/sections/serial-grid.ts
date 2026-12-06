/**
 * Pure helpers behind the spreadsheet-style serial grid (ADR-0016): reading / writing a
 * dotted field key inside an `inspectionJson`, turning typed or pasted text into a typed
 * cell value, TSV clipboard parsing / formatting (Excel-compatible), and the fill maths.
 * No Angular, no state — everything here is unit-tested on its own.
 */

/** Rectangular selection, inclusive, normalised so r1<=r2 and c1<=c2. */
export interface GridRect {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export interface GridCellRef {
  r: number;
  c: number;
}

/** What the grid needs to know about a column to edit and coerce it. */
export interface GridColumnInfo {
  fieldKey: string;
  inputType?: string;
  options?: string[];
}

export function normalizeRect(a: GridCellRef, b: GridCellRef): GridRect {
  return {
    r1: Math.min(a.r, b.r),
    c1: Math.min(a.c, b.c),
    r2: Math.max(a.r, b.r),
    c2: Math.max(a.c, b.c),
  };
}

export function rectContains(rect: GridRect, r: number, c: number): boolean {
  return r >= rect.r1 && r <= rect.r2 && c >= rect.c1 && c <= rect.c2;
}

/** Nested lookup by dotted key (`box.minOD`) or bare key (`remarks`). */
export function getJsonValue(
  json: Record<string, unknown> | null | undefined,
  key: string,
): unknown {
  let current: unknown = json;
  for (const part of key.split('.')) {
    if (typeof current !== 'object' || current === null) return undefined;
    current = (current as Record<string, unknown>)[part];
    if (current === undefined) return undefined;
  }
  return current;
}

/** A deep copy of `json` with `key` set — the input is never mutated. */
export function setJsonValue(
  json: Record<string, unknown> | null | undefined,
  key: string,
  value: unknown,
): Record<string, unknown> {
  const copy: Record<string, unknown> = json
    ? (JSON.parse(JSON.stringify(json)) as Record<string, unknown>)
    : {};
  const parts = key.split('.');
  const last = parts[parts.length - 1];
  if (last === undefined) return copy;
  let current = copy;
  for (const part of parts.slice(0, -1)) {
    const next = current[part];
    if (typeof next !== 'object' || next === null || Array.isArray(next)) {
      current[part] = {};
    }
    current = current[part] as Record<string, unknown>;
  }
  current[last] = value;
  return copy;
}

/** The cell's text as shown in the grid and copied to the clipboard. */
export function formatCellValue(value: unknown, col: GridColumnInfo): string {
  if (value === undefined || value === null || value === '') return '';
  if (col.inputType === 'boolean') {
    return value === true || value === 'true' ? 'Yes' : 'No';
  }
  // A picture's value is its id; the grid only says one is there.
  if (col.inputType === 'image') return 'Picture';
  return String(value);
}

export interface CoerceResult {
  ok: boolean;
  value?: unknown;
}

const TRUE_WORDS = new Set(['yes', 'y', 'true', 't', 'x', '1', 'oui', 'o']);
const FALSE_WORDS = new Set(['no', 'n', 'false', 'f', '0', '-', 'non']);

/**
 * Turn typed / pasted text into the value stored for this column, or `ok:false` when the
 * text does not fit the column (so the grid can skip and count it rather than store junk).
 * `prefix` lets a one-letter keystroke pick a choice ("p" → PASS) while typing; pasted text
 * must match a choice exactly (case-insensitively).
 */
export function coerceCellText(
  text: string,
  col: GridColumnInfo,
  prefix = false,
): CoerceResult {
  const t = text.trim();
  switch (col.inputType) {
    case 'number': {
      if (t === '') return { ok: true, value: null };
      const n = Number(t.replace(',', '.'));
      return Number.isFinite(n) ? { ok: true, value: n } : { ok: false };
    }
    case 'boolean': {
      if (t === '') return { ok: true, value: '' };
      const w = t.toLowerCase();
      if (TRUE_WORDS.has(w)) return { ok: true, value: true };
      if (FALSE_WORDS.has(w)) return { ok: true, value: false };
      return { ok: false };
    }
    case 'select': {
      if (t === '') return { ok: true, value: '' };
      const options = col.options ?? [];
      const w = t.toLowerCase();
      const exact = options.find((o) => o.toLowerCase() === w);
      if (exact !== undefined) return { ok: true, value: exact };
      if (prefix) {
        const starts = options.find((o) => o.toLowerCase().startsWith(w));
        if (starts !== undefined) return { ok: true, value: starts };
      }
      return { ok: false };
    }
    case 'date': {
      if (t === '') return { ok: true, value: '' };
      return /^\d{4}-\d{2}-\d{2}$/.test(t)
        ? { ok: true, value: t }
        : { ok: false };
    }
    case 'object-list':
      return { ok: false };
    default:
      return { ok: true, value: text };
  }
}

/** Whether the grid can edit this column at all (lists keep their own editor). */
export function isGridEditableColumn(col: GridColumnInfo): boolean {
  return col.inputType !== 'object-list' && col.inputType !== 'image';
}

/**
 * Parse clipboard text the way Excel writes it: rows by newline, cells by tab, and a cell
 * wrapped in double quotes may hold tabs, newlines and `""` (an escaped quote). A trailing
 * newline does not add a row.
 */
export function parseClipboard(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  while (i < src.length) {
    const ch = src[i] as string;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === '') {
      quoted = true;
      i++;
    } else if (ch === '\t') {
      row.push(cell);
      cell = '';
      i++;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else {
      cell += ch;
      i++;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The inverse of `parseClipboard` — quotes only the cells that need it. */
export function formatClipboard(rows: string[][]): string {
  return rows
    .map((row) =>
      row
        .map((c) => (/[\t\n\r"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
        .join('\t'),
    )
    .join('\n');
}

/**
 * Where a paste lands. A single copied cell pasted onto a larger selection fills the whole
 * selection (Excel's behaviour); anything else is written from the top-left of the
 * selection and clipped to the grid. Returns `[targetRow, targetCol, text]` triples.
 */
export function pasteTargets(
  data: string[][],
  selection: GridRect,
  rowCount: number,
  colCount: number,
): [number, number, string][] {
  const out: [number, number, string][] = [];
  if (data.length === 0) return out;
  const single = data.length === 1 && (data[0]?.length ?? 0) === 1;
  if (single) {
    const text = (data[0] as string[])[0] as string;
    for (let r = selection.r1; r <= selection.r2; r++) {
      for (let c = selection.c1; c <= selection.c2; c++) {
        out.push([r, c, text]);
      }
    }
    return out;
  }
  data.forEach((line, dr) => {
    line.forEach((text, dc) => {
      const r = selection.r1 + dr;
      const c = selection.c1 + dc;
      if (r < rowCount && c < colCount) out.push([r, c, text]);
    });
  });
  return out;
}

/**
 * Cells to fill when `source` is extended to cover `target` (a superset of it, grown
 * downwards/upwards or rightwards/leftwards): each new cell repeats the source cell that
 * lines up with it, cycling through the source block — Excel's fill-handle drag.
 * Returns `[targetRow, targetCol, sourceRow, sourceCol]`.
 */
export function fillPlan(
  source: GridRect,
  target: GridRect,
): [number, number, number, number][] {
  const h = source.r2 - source.r1 + 1;
  const w = source.c2 - source.c1 + 1;
  const out: [number, number, number, number][] = [];
  const mod = (n: number, m: number) => ((n % m) + m) % m;
  for (let r = target.r1; r <= target.r2; r++) {
    for (let c = target.c1; c <= target.c2; c++) {
      if (rectContains(source, r, c)) continue;
      out.push([
        r,
        c,
        source.r1 + mod(r - source.r1, h),
        source.c1 + mod(c - source.c1, w),
      ]);
    }
  }
  return out;
}

/**
 * Ctrl+D / Ctrl+R: with several rows (columns) selected, the first row (column) repeats
 * over the rest; with a single row (column), the cell above (to the left) repeats into it.
 */
export function fillDirectionPlan(
  sel: GridRect,
  direction: 'down' | 'right',
): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  if (direction === 'down') {
    const single = sel.r1 === sel.r2;
    if (single && sel.r1 === 0) return out;
    const srcRow = single ? sel.r1 - 1 : sel.r1;
    for (let r = single ? sel.r1 : sel.r1 + 1; r <= sel.r2; r++) {
      for (let c = sel.c1; c <= sel.c2; c++) out.push([r, c, srcRow, c]);
    }
    return out;
  }
  const single = sel.c1 === sel.c2;
  if (single && sel.c1 === 0) return out;
  const srcCol = single ? sel.c1 - 1 : sel.c1;
  for (let c = single ? sel.c1 : sel.c1 + 1; c <= sel.c2; c++) {
    for (let r = sel.r1; r <= sel.r2; r++) out.push([r, c, r, srcCol]);
  }
  return out;
}
