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
