/** The rework report: when it exists, who may move it, and its pipes. */
import { ok, send } from '../support/api';
import { ROLES, type Role } from '../support/config';
import { createWorld, type World } from '../support/world';

const STATUSES = [
  'DRAFT',
  'IN_INSPECTION',
  'PENDING_APPROVAL',
  'APPROVED',
  'CLOSED',
] as const;
type Status = (typeof STATUSES)[number];
type Moves = Partial<Record<Status, Status[]>>;

const LEAD: Moves = {
  DRAFT: ['IN_INSPECTION'],
  IN_INSPECTION: ['PENDING_APPROVAL'],
  PENDING_APPROVAL: ['APPROVED'],
  APPROVED: ['CLOSED', 'IN_INSPECTION'],
};
const ALLOWED: Record<Role, Moves> = {
  admin: LEAD,
  supervisor: LEAD,
  inspector: {
    DRAFT: ['IN_INSPECTION'],
    IN_INSPECTION: ['PENDING_APPROVAL'],
  },
  receiver: {},
  customer: {},
};

let world: World;
beforeAll(async () => {
  world = await createWorld();
});

const sync = (reportId: string) =>
  ok(
    world.as.inspector,
    'POST',
    `/inspection-reports/${reportId}/child-reports/sync-rework`,
  );
const child = (id: string) => ok(world.as.admin, 'GET', `/child-reports/${id}`);
const move = async (
  role: Role,
  id: string,
  toStatus: string,
  reason?: string,
) =>
  send(world.as[role], 'POST', `/child-reports/${id}/transition`, {
    toStatus,
    reason,
    version: (await child(id)).version,
  });
const pipeStatus = async (id: string) =>
  (await child(id)).serialNumbers[0].approvalStatus;
const save = async (id: string) => {
  const serialId = (await child(id)).serialNumbers[0].id;
  return send(
    world.as.inspector,
    'PATCH',
    `/child-reports/${id}/serial-numbers/${serialId}`,
    { inspectionData: { wall: '0.350', result: 'PASS' } },
  );
};

/** A parent with one pipe to rework, and its rework report at `status`. */
async function reworkAt(status: Status) {
  const parent = await world.reportAt('IN_INSPECTION');
  await world.inspect(parent, ['REWORK']);
  const id: string = (await sync(parent)).id;
  for (const next of STATUSES.slice(1, STATUSES.indexOf(status) + 1)) {
    if (next === 'PENDING_APPROVAL') await save(id);
    expect((await move('admin', id, next)).status).toBe(201);
  }
  return { parent, id };
}

describe.each(ROLES)('%s', (role) => {
  it.each(STATUSES)('from %s: refuses every unlisted move', async (from) => {
    const { id } = await reworkAt(from);
    for (const to of STATUSES) {
      if (ALLOWED[role][from]?.includes(to)) continue;
      expect([to, (await move(role, id, to, 'x')).status]).toEqual([to, 403]);
    }
    expect((await child(id)).status).toBe(from);
  });

  const moves = STATUSES.flatMap((from) =>
    (ALLOWED[role][from] ?? []).map((to) => [from, to] as const),
  );
  if (moves.length) {
    it.each(moves)('moves %s to %s', async (from, to) => {
      const { id } = await reworkAt(from);
      expect((await move(role, id, to, 'x')).status).toBe(201);
      expect((await child(id)).status).toBe(to);
    });
  }
});

it('needs a reason to reopen, and unlocks the pipes', async () => {
  const { parent, id } = await reworkAt('IN_INSPECTION');
  await save(id);
  const [pipe] = (await child(id)).serialNumbers;
  const submitted = await world.submit(parent, [pipe.id], id);
  const base = `/inspection-reports/${parent}/approval-batches/${submitted.batch.id}`;
  await ok(world.as.admin, 'POST', `${base}/approve`, {
    batchVersion: submitted.batch.version,
    reportVersion: submitted.updatedReport.version,
  });
  expect((await child(id)).status).toBe('APPROVED');
  expect(await pipeStatus(id)).toBe('APPROVED');
  expect((await move('admin', id, 'IN_INSPECTION')).status).toBe(400);
  expect((await move('admin', id, 'IN_INSPECTION', 'redo')).status).toBe(201);
  expect(await pipeStatus(id)).toBe('INSPECTED_DRAFT');
});

it.each(['DRAFT', 'PENDING_APPROVAL', 'APPROVED'] as const)(
  'locks pipe results while %s',
  async (status) => {
    const { id } = await reworkAt(status);
    expect((await save(id)).status).toBe(400);
  },
);

it('exists only while a pipe needs rework', async () => {
  const parent = await world.reportAt('IN_INSPECTION');
  await world.inspect(parent, ['REWORK']);
  const id: string = (await sync(parent)).id;
  await world.inspect(parent, ['PASS']);
  await sync(parent);
  const reply = await send(world.as.admin, 'GET', `/child-reports/${id}`);
  expect(reply.status).toBe(404);
});

it('keeps a started rework report, emptied, when nothing needs rework', async () => {
  const { parent, id } = await reworkAt('IN_INSPECTION');
  await world.inspect(parent, ['PASS']);
  await sync(parent);
  expect((await child(id)).serialNumbers).toEqual([]);
});

it('does not approve the parent while a rework batch waits', async () => {
  const { parent, id } = await reworkAt('IN_INSPECTION');
  await save(id);
  const [reworkPipe] = (await child(id)).serialNumbers;
  await world.submit(parent, [reworkPipe.id], id);
  const [pipe] = await world.pipes(parent);
  const submitted = await world.submit(parent, [pipe.id]);
  await ok(
    world.as.admin,
    'POST',
    `/inspection-reports/${parent}/approval-batches/${submitted.batch.id}/approve`,
    {
      batchVersion: submitted.batch.version,
      reportVersion: submitted.updatedReport.version,
    },
  );
  expect((await world.report(parent)).status).toBe('IN_INSPECTION');
});

describe('a change checks the version', () => {
  const send1 = (id: string, body: Record<string, unknown>) =>
    send(world.as.inspector, 'POST', `/child-reports/${id}/transition`, body);

  it('refuses a move made on an outdated version', async () => {
    const { id } = await reworkAt('DRAFT');
    const { version } = await child(id);
    const reply = await send1(id, {
      toStatus: 'IN_INSPECTION',
      version: version + 5,
    });
    expect(reply.status).toBe(409);
    expect((await child(id)).status).toBe('DRAFT');
  });

  it('refuses a move that sends no version', async () => {
    const { id } = await reworkAt('DRAFT');
    expect((await send1(id, { toStatus: 'IN_INSPECTION' })).status).toBe(400);
  });

  it('counts each move as a new version', async () => {
    const { id } = await reworkAt('DRAFT');
    const { version } = await child(id);
    expect(
      (await send1(id, { toStatus: 'IN_INSPECTION', version })).status,
    ).toBe(201);
    expect((await child(id)).version).toBe(version + 1);
    const again = await send1(id, { toStatus: 'PENDING_APPROVAL', version });
    expect(again.status).toBe(409);
  });
});

it('a plain edit never changes the status', async () => {
  const { id } = await reworkAt('DRAFT');
  const reply = await send(world.as.admin, 'PATCH', `/child-reports/${id}`, {
    version: (await child(id)).version,
    status: 'APPROVED',
  });
  expect(reply.status).toBe(400);
  expect((await child(id)).status).toBe('DRAFT');
});
