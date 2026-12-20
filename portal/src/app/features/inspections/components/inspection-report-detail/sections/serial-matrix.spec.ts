import { LocalSerialNumber } from '@portal/core/offline/models/types';
import { getSerialCellText, SerialTableColumn } from './serial-matrix';

const col = (inputType: string): SerialTableColumn => ({
  id: 'thread',
  label: 'Thread photo',
  kind: 'text',
  fieldKey: 'thread',
  isSectionEnd: false,
  inputType,
});

const sn = (thread?: string) =>
  ({ inspectionJson: { thread } }) as unknown as LocalSerialNumber;

describe('getSerialCellText', () => {
  it('says Picture instead of the stored id for an image column', () => {
    expect(getSerialCellText(sn('153df57c-8bf6'), col('image'))).toBe(
      'Picture',
    );
  });

  it('shows a dash for an empty picture and the raw text for other types', () => {
    expect(getSerialCellText(sn(undefined), col('image'))).toBe('-');
    expect(getSerialCellText(sn('abc'), col('text'))).toBe('abc');
  });
});

describe('getSerialCellText for a yes/no column', () => {
  const yesNo: SerialTableColumn = {
    id: 'ok',
    label: 'Passed',
    kind: 'bool',
    fieldKey: 'ok',
    isSectionEnd: false,
    inputType: 'boolean',
  };
  const withValue = (ok: unknown) =>
    ({ inspectionJson: { ok } }) as unknown as LocalSerialNumber;

  it('shows Yes and No, as the editable grid does', () => {
    expect(getSerialCellText(withValue(true), yesNo)).toBe('Yes');
    expect(getSerialCellText(withValue(false), yesNo)).toBe('No');
  });

  it('reads stored text the same way, so No is never shown as Yes', () => {
    expect(getSerialCellText(withValue('true'), yesNo)).toBe('Yes');
    expect(getSerialCellText(withValue('false'), yesNo)).toBe('No');
  });

  it('shows a dash only when nothing was entered', () => {
    expect(getSerialCellText(withValue(undefined), yesNo)).toBe('-');
    expect(getSerialCellText(withValue(null), yesNo)).toBe('-');
    expect(getSerialCellText(withValue(''), yesNo)).toBe('-');
  });
});
