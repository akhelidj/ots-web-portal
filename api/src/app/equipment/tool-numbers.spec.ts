import {
  NOT_APPLICABLE,
  normalizeToolNumbers,
  splitToolNumbers,
} from './tool-numbers';

describe('tool numbers (`;` separated list)', () => {
  it('splits, trims and drops empty parts', () => {
    expect(splitToolNumbers(' A1 ; B2 ;; C3 ;')).toEqual(['A1', 'B2', 'C3']);
  });

  it('treats a single number as a one item list and nothing as empty', () => {
    expect(splitToolNumbers('SN-1')).toEqual(['SN-1']);
    expect(splitToolNumbers('')).toEqual([]);
    expect(splitToolNumbers('  ')).toEqual([]);
    expect(splitToolNumbers(null)).toEqual([]);
    expect(splitToolNumbers(undefined)).toEqual([]);
  });

  it('normalizes to a canonical string: trimmed, no duplicates, order kept', () => {
    expect(normalizeToolNumbers('A1 ; B2;;A1; C3')).toBe('A1;B2;C3');
    expect(normalizeToolNumbers('SN-1')).toBe('SN-1');
    expect(normalizeToolNumbers('')).toBe('');
    expect(normalizeToolNumbers(undefined)).toBe('');
  });

  it('keeps commas and spaces inside a number untouched', () => {
    expect(normalizeToolNumbers('AB 12, X;CD 34')).toBe('AB 12, X;CD 34');
  });

  it('names the not-applicable value in one place', () => {
    expect(NOT_APPLICABLE).toBe('N/A');
  });
});
