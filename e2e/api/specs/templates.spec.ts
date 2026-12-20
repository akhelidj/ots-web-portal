/** Template versions: upload, approval, rejection and retirement. */
import { send } from '../support/api';
import type { Role } from '../support/config';
import { createWorld, DEFINITION, type World } from '../support/world';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});

const row = async (id: string) => {
  const list = (await send(world.as.admin, 'GET', '/templates')).body;
  const rows = list.items ?? list;
  const found = rows.find((t: { id: string }) => t.id === id);
  return [found.status, found.approvalStatus];
};
const usable = async (key: string) => {
  const list = (
    await send(world.as.admin, 'GET', '/inspection-reports/available-templates')
  ).body;
  return (list.items ?? list).some(
    (t: { templateKey: string }) => t.templateKey === key,
  );
};
const decide = (id: string, what: string, body?: unknown, by: Role = 'admin') =>
  send(world.as[by], 'PATCH', `/templates/${id}/${what}`, body);

it("holds a supervisor's upload until an admin approves it", async () => {
  const key = world.unique('SUP');
  const { id } = await world.uploadTemplate(key, 'supervisor');
  await world.define(id, 'supervisor');
  expect(await row(id)).toEqual(['ACTIVE', 'PENDING_APPROVAL']);
  expect(await usable(key)).toBe(false);
  expect((await decide(id, 'approve')).status).toBe(200);
  expect(await row(id)).toEqual(['ACTIVE', 'APPROVED']);
  expect(await usable(key)).toBe(true);
});

it('rejects only with a reason, and a later definition resubmits', async () => {
  const { id } = await world.uploadTemplate(world.unique('REJ'), 'supervisor');
  expect((await decide(id, 'reject', { reason: ' ' })).status).toBe(400);
  expect((await decide(id, 'reject', { reason: 'wrong' })).status).toBe(200);
  expect(await row(id)).toEqual(['ACTIVE', 'REJECTED']);
  expect((await decide(id, 'approve')).status).toBe(400);
  await world.define(id, 'supervisor');
  expect(await row(id)).toEqual(['ACTIVE', 'PENDING_APPROVAL']);
});

it('cannot reject an approved version', async () => {
  const { id } = await world.uploadTemplate(world.unique('OKD'));
  expect((await decide(id, 'reject', { reason: 'late' })).status).toBe(400);
  expect(await row(id)).toEqual(['ACTIVE', 'APPROVED']);
});

it('keeps the last active version of a key', async () => {
  const { id } = await world.uploadTemplate(world.unique('ONE'));
  expect((await decide(id, 'deprecate')).status).toBe(400);
  expect(await row(id)).toEqual(['ACTIVE', 'APPROVED']);
});

it('retires the previous version when a new one is uploaded', async () => {
  const key = world.unique('TWO');
  const first = await world.uploadTemplate(key);
  const second = await world.uploadTemplate(key);
  expect(await row(first.id)).toEqual(['DEPRECATED', 'APPROVED']);
  expect(await row(second.id)).toEqual(['ACTIVE', 'APPROVED']);
});

it('does not let a saved definition be replaced', async () => {
  const { id } = await world.uploadTemplate(world.unique('DEF'));
  await world.define(id);
  const reply = await send(
    world.as.admin,
    'PUT',
    `/templates/${id}/definition`,
    DEFINITION,
  );
  expect(reply.status).toBe(409);
});
