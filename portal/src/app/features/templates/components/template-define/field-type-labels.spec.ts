import {
  childReportTypeLabel,
  FIELD_TYPE_HINTS,
  FIELD_TYPE_LABELS,
  fieldTypeLabel,
} from './field-type-labels';

describe('field type labels', () => {
  it('names every wizard type in plain words', () => {
    expect(fieldTypeLabel('select')).toBe('Choice from a list');
    expect(fieldTypeLabel('object-list')).toBe('List of tools');
    expect(fieldTypeLabel('boolean')).toBe('Yes / No');
    expect(fieldTypeLabel('signature')).toBe('Customer signature');
    expect(fieldTypeLabel('statistic')).toBe('Statistic');
    expect(fieldTypeLabel('image')).toBe('Picture');
  });

  it('has a hint for every labelled type', () => {
    expect(Object.keys(FIELD_TYPE_HINTS).sort()).toEqual(
      Object.keys(FIELD_TYPE_LABELS).sort(),
    );
  });

  it('falls back to the raw value for an unknown type', () => {
    expect(fieldTypeLabel('mystery')).toBe('mystery');
    expect(childReportTypeLabel('REWORK')).toBe('Rework report');
  });
});
