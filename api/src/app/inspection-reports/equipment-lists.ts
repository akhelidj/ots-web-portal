import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NOT_APPLICABLE, splitToolNumbers } from '../equipment/tool-numbers';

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
 * A batch number is never typed into a report: a list row that carries one must be one of
 * the numbers of an inventory tool of that name (the Equipment page, managed by supervisors
 * and admins; a tool's `number` may list several, separated by `;`), be `N/A` (no number
 * applies), or already be on the report. Rows already stored stay valid even if the tool was
 * later renamed, changed or deleted — a report keeps its own copy of the value (ADR-0014).
 * Rows without a number (names only, e.g. an inspection method) are unaffected.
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
      if (entry.number === NOT_APPLICABLE) continue;
      if (!already.has(key(entry))) unknown.push(entry);
    }
  }
  if (unknown.length === 0) return;

  // A tool's number is a `;` list, so match on the NAME and look inside each tool's list.
  const found = await prisma.tool.findMany({
    where: { tenantId, name: { in: [...new Set(unknown.map((e) => e.name))] } },
    select: { name: true, number: true },
  });
  const known = new Set<string>();
  for (const tool of found) {
    for (const number of splitToolNumbers(tool.number)) {
      known.add(key({ name: tool.name, number }));
    }
  }
  const missing = unknown.find((e) => !known.has(key(e)));
  if (missing) {
    throw new BadRequestException(
      `Batch number "${missing.number}" on "${missing.name}" is not in the equipment list. Pick the equipment from the list; only a supervisor or admin can change a batch number.`,
    );
  }
}
