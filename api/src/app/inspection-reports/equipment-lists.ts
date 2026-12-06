import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

interface ListEntry {
  name: string;
  number: string;
}

const key = (e: ListEntry) => `${e.name}\u0000${e.number}`;

/** The `{ name, number }` rows of a list value that carry a batch number. */
function numbered(value: unknown): ListEntry[] {
  if (!Array.isArray(value)) return [];
  const out: ListEntry[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const number =
      typeof rec['number'] === 'string' ? rec['number'].trim() : '';
    if (number === '') continue;
    out.push({
      name: typeof rec['name'] === 'string' ? rec['name'].trim() : '',
      number,
    });
  }
  return out;
}

/**
 * A batch number is never typed into a report: a list row that carries one must be an
 * inventory tool (the Equipment page, managed by supervisors and admins) or already be on
 * the report. Rows already stored stay valid even if the tool was later renamed, changed or
 * deleted — a report keeps its own copy of the value (ADR-0014). Rows without a number
 * (names only, e.g. an inspection method) are unaffected.
 */
export async function assertBatchNumbersFromInventory(
  prisma: PrismaService,
  tenantId: string,
  listKeys: ReadonlySet<string>,
  incoming: Record<string, unknown>,
  stored: Record<string, unknown>,
): Promise<void> {
  const unknown: ListEntry[] = [];
  for (const listKey of listKeys) {
    if (!(listKey in incoming)) continue;
    const already = new Set(numbered(stored[listKey]).map(key));
    for (const entry of numbered(incoming[listKey])) {
      if (!already.has(key(entry))) unknown.push(entry);
    }
  }
  if (unknown.length === 0) return;

  const found = await prisma.tool.findMany({
    where: {
      tenantId,
      OR: unknown.map((e) => ({ name: e.name, number: e.number })),
    },
    select: { name: true, number: true },
  });
  const known = new Set(found.map(key));
  const missing = unknown.find((e) => !known.has(key(e)));
  if (missing) {
    throw new BadRequestException(
      `Batch number "${missing.number}" on "${missing.name}" is not in the equipment list. Pick the equipment from the list; only a supervisor or admin can change a batch number.`,
    );
  }
}
