/** Every role, from every status, to every status. These tables are the specification. */
import { send } from '../support/api';
import { ROLES, type Role } from '../support/config';
import { createWorld, type World } from '../support/world';

const STATUSES = [
  'DRAFT',
  'RECEIVED',
  'READY_FOR_CLEANING',
  'READY_FOR_INSPECTION',
  'IN_INSPECTION',
  'PENDING_APPROVAL',
  'APPROVED',
  'ON_HOLD',
  'CLOSED',
] as const;
type Status = (typeof STATUSES)[number];
type Moves = Partial<Record<Status, Status[]>>;

const LEAD: Moves = {
  DRAFT: ['RECEIVED', 'ON_HOLD', 'CLOSED'],
  RECEIVED: ['READY_FOR_CLEANING', 'ON_HOLD', 'CLOSED'],
  READY_FOR_CLEANING: ['READY_FOR_INSPECTION', 'ON_HOLD', 'CLOSED'],
  READY_FOR_INSPECTION: ['IN_INSPECTION', 'ON_HOLD', 'CLOSED'],
  IN_INSPECTION: ['PENDING_APPROVAL', 'ON_HOLD', 'CLOSED'],
  PENDING_APPROVAL: ['IN_INSPECTION', 'APPROVED', 'ON_HOLD', 'CLOSED'],
  APPROVED: ['ON_HOLD', 'CLOSED', 'IN_INSPECTION'],
  // The report was held from IN_INSPECTION, the only status it may resume to.
  ON_HOLD: ['IN_INSPECTION', 'CLOSED'],
  CLOSED: ['APPROVED', 'IN_INSPECTION'],
};

const ALLOWED: Record<Role, Moves> = {
  admin: LEAD,
  supervisor: LEAD,
  inspector: {
    READY_FOR_INSPECTION: ['IN_INSPECTION'],
    IN_INSPECTION: ['PENDING_APPROVAL', 'ON_HOLD'],
  },
  receiver: {
    DRAFT: ['RECEIVED'],
    RECEIVED: ['READY_FOR_CLEANING'],
    READY_FOR_CLEANING: ['READY_FOR_INSPECTION'],
  },
  customer: {},
};

let world: World;
const parked = new Map<Status, string>();

beforeAll(async () => {
  world = await createWorld();
  for (const status of STATUSES) {
    const id = await world.reportAt(status);
    if (status === 'IN_INSPECTION') await world.inspect(id);
    parked.set(status, id);
  }
});

const move = async (
  role: Role,
  id: string,
  toStatus: string,
  reason?: string,
) =>
  send(world.as[role], 'POST', `/inspection-reports/${id}/transitions`, {
    toStatus,
    version: (await world.report(id)).version,
    reason,
  });

describe.each(ROLES)('%s', (role) => {
  it.each(STATUSES)('from %s: refuses every unlisted move', async (from) => {
    const id = parked.get(from) as string;
    for (const to of STATUSES) {
      if (ALLOWED[role][from]?.includes(to)) continue;
      const reply = await move(role, id, to, 'safety net');
      const wrongResume =
        from === 'ON_HOLD' && ['admin', 'supervisor'].includes(role);
      expect([to, reply.status]).toEqual([to, wrongResume ? 400 : 403]);
    }
    expect((await world.report(id)).status).toBe(from);
  });

  const moves = STATUSES.flatMap((from) =>
    (ALLOWED[role][from] ?? []).map((to) => [from, to] as const),
  );
  if (moves.length) {
    it.each(moves)('moves %s to %s', async (from, to) => {
      const id = await world.reportAt(from);
      if (to === 'PENDING_APPROVAL') await world.inspect(id);
      const reply = await move(role, id, to, 'safety net');
      // Approval needs every pipe approved; those moves are tested in report-status-rules.
      if (from === 'PENDING_APPROVAL' && to === 'APPROVED') {
        expect(reply.status).toBe(400);
        return;
      }
      expect(reply.status).toBe(201);
      expect((await world.report(id)).status).toBe(to);
    });
  }
});

describe('a reason is required', () => {
  it.each([
    ['DRAFT', 'ON_HOLD'],
    ['APPROVED', 'IN_INSPECTION'],
    ['CLOSED', 'APPROVED'],
    ['CLOSED', 'IN_INSPECTION'],
  ])('%s to %s', async (from, to) => {
    const id = await world.reportAt(from);
    expect((await move('admin', id, to)).status).toBe(400);
    expect((await world.report(id)).status).toBe(from);
  });
});

it('refuses an outdated version', async () => {
  const id = await world.newReport();
  const reply = await send(
    world.as.admin,
    'POST',
    `/inspection-reports/${id}/transitions`,
    { toStatus: 'RECEIVED', version: 99 },
  );
  expect(reply.status).toBe(409);
});

it('needs inspected pipes before approval can be asked', async () => {
  const id = await world.reportAt('IN_INSPECTION');
  expect((await move('admin', id, 'PENDING_APPROVAL')).status).toBe(400);
});
