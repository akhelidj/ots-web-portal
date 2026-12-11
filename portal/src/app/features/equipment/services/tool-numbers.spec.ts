import { NOT_APPLICABLE, splitToolNumbers } from './tool-numbers';

describe('tool numbers (`;` separated list)', () => {
  it('splits, trims and drops empty parts', () => {
    expect(splitToolNumbers(' A1 ; B2 ;; C3 ;')).toEqual(['A1', 'B2', 'C3']);
  });

  it('reads one number, nothing and a missing value', () => {
    expect(splitToolNumbers('SN-1')).toEqual(['SN-1']);
    expect(splitToolNumbers('')).toEqual([]);
    expect(splitToolNumbers(null)).toEqual([]);
    expect(splitToolNumbers(undefined)).toEqual([]);
  });

  it('uses the same N/A value as the API', () => {
    expect(NOT_APPLICABLE).toBe('N/A');
  });
});
