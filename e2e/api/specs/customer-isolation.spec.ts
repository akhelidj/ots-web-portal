/** A customer sees their own company's reports and nobody else's. */
import { login, ok, send } from '../support/api';
import { createWorld, imageForm, type World } from '../support/world';

let world: World;
let outsider: string;
let reportId: string;

beforeAll(async () => {
  world = await createWorld();
  const company = await ok(world.as.admin, 'POST', '/customers', {
    name: world.unique('OTHER'),
  });
  const email = `outsider${Date.now()}@example.test`;
  const password = 'password-for-tests';
  await ok(world.as.admin, 'POST', '/users', {
    email,
    name: 'Outsider',
    role: 'CUSTOMER',
    customerId: company.id,
    password,
  });
  outsider = (await login(email, password)).accessToken;

  reportId = await world.reportAt('IN_INSPECTION');
  await world.inspect(reportId);
  await world.move(reportId, 'PENDING_APPROVAL');
  await world.move(reportId, 'APPROVED');
});

const listed = async (token: string) => {
  const list = await ok(token, 'GET', '/inspection-reports');
  return (list.items ?? list).map((r: { id: string }) => r.id);
};

it('lists a report to its own customer only', async () => {
  expect(await listed(world.as.customer)).toContain(reportId);
  expect(await listed(outsider)).toEqual([]);
});

it.each(['', '/serial-numbers', '/signatures', '/export?format=xlsx'])(
  'hides /inspection-reports/:id%s from another customer',
  async (suffix) => {
    const path = `/inspection-reports/${reportId}${suffix}`;
    expect((await send(world.as.customer, 'GET', path)).status).toBe(200);
    expect([403, 404]).toContain((await send(outsider, 'GET', path)).status);
  },
);

it('does not let another customer sign it', async () => {
  const path = `/inspection-reports/${reportId}/signatures/customerSignature`;
  const reply = await send(outsider, 'PUT', path, imageForm());
  expect([403, 404]).toContain(reply.status);
});
