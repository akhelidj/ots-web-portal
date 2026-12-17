/**
 * Behaviour that is probably wrong, pinned as it is today so that a refactor
 * cannot change it by accident. Fixing one means changing its test on purpose.
 */
import { send } from '../support/api';
import { createWorld, type World } from '../support/world';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});

it('a plain edit can set any report status, skipping the workflow', async () => {
  const id = await world.newReport();
  const { version } = await world.report(id);
  const reply = await send(
    world.as.receiver,
    'PATCH',
    `/inspection-reports/${id}`,
    { version, status: 'APPROVED' },
  );
  expect(reply.status).toBe(200);
  expect((await world.report(id)).status).toBe('APPROVED');
});

it('a report can be approved while its pipes are not', async () => {
  const id = await world.reportAt('PENDING_APPROVAL');
  await world.move(id, 'APPROVED');
  expect((await world.pipes(id))[0].approvalStatus).toBe('INSPECTED_DRAFT');
});

it('a draft can be closed and then approved', async () => {
  const id = await world.newReport([]);
  await world.move(id, 'CLOSED');
  await world.move(id, 'APPROVED');
  expect((await world.report(id)).status).toBe('APPROVED');
});
