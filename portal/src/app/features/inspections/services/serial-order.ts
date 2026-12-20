import { LocalSerialNumber } from '@portal/core/offline/models/types';

/**
 * The pipes in the order they were written, whatever they are renamed to. Rows with the same
 * time (written before the order was kept) fall back to alphabetical, as they always were.
 */
export function inEntryOrder(
  serials: LocalSerialNumber[],
): LocalSerialNumber[] {
  const time = (s: LocalSerialNumber) =>
    s.createdAt ? new Date(s.createdAt).getTime() : 0;
  return [...serials].sort(
    (a, b) => time(a) - time(b) || a.value.localeCompare(b.value),
  );
}
