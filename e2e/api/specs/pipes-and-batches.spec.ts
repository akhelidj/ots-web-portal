/** Pipe approval, approval batches and what reopening does to them. */
import { send } from '../support/api';
import { createWorld, type World } from '../support/world';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});

const statuses = async (reportId: string) =>
  (await world.pipes(reportId)).map(
    (p: { approvalStatus: string }) => p.approvalStatus,
  );

async function inspected(serials: string[]) {
  const id = await world.reportAt('IN_INSPECTION', serials);
  await world.inspect(id);
  const ids: string[] = (await world.pipes(id)).map(
    (p: { id: string }) => p.id,
  );
  return { id, ids };
}

async function decide(
  reportId: string,
  submitted: { batch: { id: string } },
  decision: 'approve' | 'return',
  extra: Record<string, unknown> = {},
) {
  const base = `/inspection-reports/${reportId}/approval-batches/${submitted.batch.id}`;
  const batch = (await send(world.as.admin, 'GET', base)).body;
  return send(world.as.admin, 'POST', `${base}/${decision}`, {
    batchVersion: batch.version,
    reportVersion: (await world.report(reportId)).version,
    ...(decision === 'return' ? { reason: 'check again' } : {}),
    ...extra,
  });
}

const edit = async (reportId: string, index = 0) => {
  const pipe = (await world.pipes(reportId))[index];
  return send(world.as.inspector, 'PATCH', `/serial-numbers/${pipe.id}`, {
    version: pipe.version,
    inspectionData: { wall: '0.400', result: 'PASS' },
  });
};

it('marks a pipe inspected when its results are first saved', async () => {
  const id = await world.reportAt('IN_INSPECTION');
  expect(await statuses(id)).toEqual(['NOT_INSPECTED']);
  await world.inspect(id);
  expect(await statuses(id)).toEqual(['INSPECTED_DRAFT']);
});

it('submits only inspected pipes', async () => {
  const id = await world.reportAt('IN_INSPECTION');
  const [pipe] = await world.pipes(id);
  const reply = await send(
    world.as.inspector,
    'POST',
    `/inspection-reports/${id}/approval-batches`,
    {
      serialNumberIds: [pipe.id],
      reportVersion: (await world.report(id)).version,
    },
  );
  expect(reply.status).toBe(400);
  expect(await statuses(id)).toEqual(['NOT_INSPECTED']);
});

it('locks a submitted pipe, and an approved one', async () => {
  const { id, ids } = await inspected(['A', 'B']);
  const submitted = await world.submit(id, ids.slice(0, 1));
  expect(await statuses(id)).toEqual([
    'SUBMITTED_FOR_APPROVAL',
    'INSPECTED_DRAFT',
  ]);
  expect((await edit(id)).status).toBe(400);
  await decide(id, submitted, 'approve');
  expect(await statuses(id)).toEqual(['APPROVED', 'INSPECTED_DRAFT']);
  expect((await edit(id)).status).toBe(400);
});

it('gives returned pipes back to the inspector', async () => {
  const { id, ids } = await inspected(['A']);
  const submitted = await world.submit(id, ids);
  expect((await decide(id, submitted, 'return')).status).toBe(201);
  expect(await statuses(id)).toEqual(['INSPECTED_DRAFT']);
  expect((await edit(id)).status).toBe(200);
});

it.each(['approve', 'return'] as const)(
  'does not %s a batch that is already decided',
  async (decision) => {
    const { id, ids } = await inspected(['A', 'B']);
    const submitted = await world.submit(id, ids.slice(0, 1));
    await decide(id, submitted, 'approve');
    expect((await decide(id, submitted, decision)).status).toBe(400);
  },
);

it('approves the report only when its last pipe is approved', async () => {
  const { id, ids } = await inspected(['A', 'B']);
  const first = await world.submit(id, ids.slice(0, 1));
  const second = await world.submit(id, ids.slice(1));
  await decide(id, first, 'approve');
  expect((await world.report(id)).status).toBe('IN_INSPECTION');
  await decide(id, second, 'approve');
  expect((await world.report(id)).status).toBe('APPROVED');
});

it('makes approved pipes editable again after a reopening', async () => {
  const { id, ids } = await inspected(['A']);
  await decide(id, await world.submit(id, ids), 'approve');
  await world.move(id, 'IN_INSPECTION');
  expect(await statuses(id)).toEqual(['INSPECTED_DRAFT']);
  expect((await edit(id)).status).toBe(200);
});

it('removes pipes only before the inspection stage', async () => {
  const early = await world.reportAt('READY_FOR_CLEANING');
  const late = await world.reportAt('READY_FOR_INSPECTION');
  const remove = async (reportId: string) =>
    (
      await send(
        world.as.admin,
        'DELETE',
        `/serial-numbers/${(await world.pipes(reportId))[0].id}`,
      )
    ).status;
  expect(await remove(early)).toBe(200);
  expect(await remove(late)).toBe(400);
});
