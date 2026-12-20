import { LocalSerialNumber } from '@portal/core/offline/models/types';
import { inEntryOrder } from './serial-order';

const sn = (value: string, createdAt?: string) =>
  ({ id: value, value, createdAt }) as LocalSerialNumber;

describe('inEntryOrder', () => {
  it('keeps the order they were written in, not alphabetical', () => {
    const list = [
      sn('5', '2026-01-01T00:00:00.000Z'),
      sn('1', '2026-01-01T00:00:00.001Z'),
      sn('2', '2026-01-01T00:00:00.002Z'),
    ];
    expect(
      inEntryOrder([list[2], list[0], list[1]]).map((s) => s.value),
    ).toEqual(['5', '1', '2']);
  });

  it('keeps the place of a pipe that was renamed', () => {
    const list = [
      sn('5', '2026-01-01T00:00:00.000Z'),
      sn('10', '2026-01-01T00:00:00.001Z'), // was 1
      sn('2', '2026-01-01T00:00:00.002Z'),
    ];
    expect(inEntryOrder(list).map((s) => s.value)).toEqual(['5', '10', '2']);
  });

  it('falls back to alphabetical for pipes with no time', () => {
    expect(inEntryOrder([sn('b'), sn('a')]).map((s) => s.value)).toEqual([
      'a',
      'b',
    ]);
  });
});
