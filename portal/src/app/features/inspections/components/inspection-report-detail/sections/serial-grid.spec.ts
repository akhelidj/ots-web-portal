import {
  coerceCellText,
  fillDirectionPlan,
  fillPlan,
  formatCellValue,
  isGridEditableColumn,
  formatClipboard,
  getJsonValue,
  normalizeRect,
  parseClipboard,
  pasteTargets,
  setJsonValue,
} from './serial-grid';

describe('serial grid helpers (ADR-0016)', () => {
  describe('json access', () => {
    it('reads and writes dotted keys without mutating the input', () => {
      const base = { box: { od: 1 }, remarks: 'x' };
      const next = setJsonValue(base, 'box.id', 2);
      expect(next).toEqual({ box: { od: 1, id: 2 }, remarks: 'x' });
      expect(base).toEqual({ box: { od: 1 }, remarks: 'x' });
      expect(getJsonValue(next, 'box.id')).toBe(2);
      expect(getJsonValue(next, 'box.missing')).toBeUndefined();
    });

    it('creates the path on an empty or missing json', () => {
      expect(setJsonValue(undefined, 'a.b.c', 'v')).toEqual({
        a: { b: { c: 'v' } },
      });
    });
  });

  describe('coerceCellText', () => {
    const num = { fieldKey: 'n', inputType: 'number' };
    const bool = { fieldKey: 'b', inputType: 'boolean' };
    const sel = {
      fieldKey: 's',
      inputType: 'select',
      options: ['PASS', 'SCRAP'],
    };
    const date = { fieldKey: 'd', inputType: 'date' };

    it('numbers: parses, accepts a decimal comma, clears to null, rejects text', () => {
      expect(coerceCellText('12.5', num)).toEqual({ ok: true, value: 12.5 });
      expect(coerceCellText('12,5', num)).toEqual({ ok: true, value: 12.5 });
      expect(coerceCellText('', num)).toEqual({ ok: true, value: null });
      expect(coerceCellText('abc', num).ok).toBe(false);
    });

    it('booleans: understands yes/no style words', () => {
      expect(coerceCellText('Yes', bool).value).toBe(true);
      expect(coerceCellText('x', bool).value).toBe(true);
      expect(coerceCellText('no', bool).value).toBe(false);
      expect(coerceCellText('maybe', bool).ok).toBe(false);
    });

    it('selects: exact match ignoring case; a prefix only while typing', () => {
      expect(coerceCellText('pass', sel).value).toBe('PASS');
      expect(coerceCellText('p', sel).ok).toBe(false);
      expect(coerceCellText('s', sel, true).value).toBe('SCRAP');
      expect(coerceCellText('nope', sel, true).ok).toBe(false);
    });

    it('dates: ISO only', () => {
      expect(coerceCellText('2026-12-04', date).value).toBe('2026-12-04');
      expect(coerceCellText('04/12/2026', date).ok).toBe(false);
    });

    it('text is kept as typed', () => {
      expect(
        coerceCellText(' a b ', { fieldKey: 't', inputType: 'text' }),
      ).toEqual({ ok: true, value: ' a b ' });
    });
  });

  it('shows a picture column as Picture and does not edit it in the grid', () => {
    const col = { fieldKey: 'p', inputType: 'image' };
    expect(formatCellValue('img-1', col)).toBe('Picture');
    expect(formatCellValue('', col)).toBe('');
    expect(isGridEditableColumn(col)).toBe(false);
  });

  it('formats cell values for display and the clipboard', () => {
    expect(formatCellValue(true, { fieldKey: 'b', inputType: 'boolean' })).toBe(
      'Yes',
    );
    expect(
      formatCellValue(false, { fieldKey: 'b', inputType: 'boolean' }),
    ).toBe('No');
    expect(formatCellValue(null, { fieldKey: 'n', inputType: 'number' })).toBe(
      '',
    );
    expect(formatCellValue(0, { fieldKey: 'n', inputType: 'number' })).toBe(
      '0',
    );
  });

  describe('clipboard text', () => {
    it('parses tab/newline cells and ignores one trailing newline', () => {
      expect(parseClipboard('a\tb\nc\td\n')).toEqual([
        ['a', 'b'],
        ['c', 'd'],
      ]);
      expect(parseClipboard('a\r\nb')).toEqual([['a'], ['b']]);
    });

    it('handles quoted cells with tabs, newlines and doubled quotes', () => {
      expect(parseClipboard('"a\tb"\t"x\ny"\t"say ""hi"""')).toEqual([
        ['a\tb', 'x\ny', 'say "hi"'],
      ]);
    });

    it('round-trips through formatClipboard', () => {
      const rows = [
        ['plain', 'has\ttab'],
        ['multi\nline', 'q"uote'],
      ];
      expect(parseClipboard(formatClipboard(rows))).toEqual(rows);
    });
  });

  describe('paste placement', () => {
    const sel = normalizeRect({ r: 1, c: 1 }, { r: 1, c: 1 });

    it('writes a block from the top-left and clips to the grid', () => {
      const t = pasteTargets(
        [
          ['a', 'b'],
          ['c', 'd'],
        ],
        sel,
        3,
        3,
      );
      expect(t).toEqual([
        [1, 1, 'a'],
        [1, 2, 'b'],
        [2, 1, 'c'],
        [2, 2, 'd'],
      ]);
      expect(
        pasteTargets(
          [
            ['a', 'b'],
            ['c', 'd'],
          ],
          sel,
          2,
          2,
        ),
      ).toEqual([[1, 1, 'a']]);
    });

    it('fills a whole selection with one pasted value', () => {
      const big = normalizeRect({ r: 0, c: 0 }, { r: 1, c: 1 });
      expect(pasteTargets([['x']], big, 5, 5)).toHaveLength(4);
    });
  });

  describe('fill', () => {
    it('Ctrl+D: first row repeats down a multi-row selection', () => {
      const sel = normalizeRect({ r: 0, c: 1 }, { r: 2, c: 2 });
      expect(fillDirectionPlan(sel, 'down')).toEqual([
        [1, 1, 0, 1],
        [1, 2, 0, 2],
        [2, 1, 0, 1],
        [2, 2, 0, 2],
      ]);
    });

    it('Ctrl+D on one cell copies the cell above; nothing above → nothing', () => {
      const one = normalizeRect({ r: 3, c: 0 }, { r: 3, c: 0 });
      expect(fillDirectionPlan(one, 'down')).toEqual([[3, 0, 2, 0]]);
      const top = normalizeRect({ r: 0, c: 0 }, { r: 0, c: 0 });
      expect(fillDirectionPlan(top, 'down')).toEqual([]);
    });

    it('Ctrl+R repeats the first column rightwards', () => {
      const sel = normalizeRect({ r: 0, c: 0 }, { r: 1, c: 2 });
      expect(fillDirectionPlan(sel, 'right')).toEqual([
        [0, 1, 0, 0],
        [1, 1, 1, 0],
        [0, 2, 0, 0],
        [1, 2, 1, 0],
      ]);
    });

    it('drag-fill cycles through a multi-row source', () => {
      const src = normalizeRect({ r: 0, c: 0 }, { r: 1, c: 0 });
      const target = normalizeRect({ r: 0, c: 0 }, { r: 4, c: 0 });
      expect(fillPlan(src, target)).toEqual([
        [2, 0, 0, 0],
        [3, 0, 1, 0],
        [4, 0, 0, 0],
      ]);
    });

    it('drag-fill upwards cycles backwards from the source', () => {
      const src = normalizeRect({ r: 3, c: 0 }, { r: 4, c: 0 });
      const target = normalizeRect({ r: 1, c: 0 }, { r: 4, c: 0 });
      expect(fillPlan(src, target)).toEqual([
        [1, 0, 3, 0],
        [2, 0, 4, 0],
      ]);
    });
  });
});
