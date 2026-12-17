/** Who may call which route. Ids are made up: only the access decision is tested. */
import { login, ok, send, tokens } from '../support/api';
import { ROLES, type Role } from '../support/config';
import { imageForm } from '../support/world';

const ID = '00000000-0000-4000-8000-000000000000';

const ALL: Role[] = [...ROLES];
const STAFF: Role[] = ['admin', 'supervisor', 'inspector', 'receiver'];
const LEADS: Role[] = ['admin', 'supervisor'];
const ADMIN: Role[] = ['admin'];
const INTAKE: Role[] = ['admin', 'supervisor', 'receiver'];
const INSPECTING: Role[] = ['admin', 'supervisor', 'inspector'];
const CUSTOMER: Role[] = ['customer'];

const ROUTES: [method: string, path: string, allowed: Role[]][] = [
  ['GET', '/auth/me', ALL],
  ['GET', '/child-reports', ALL],
  ['GET', `/child-reports/${ID}`, ALL],
  ['GET', `/child-reports/${ID}/transitions`, ALL],
  ['POST', `/inspection-reports/${ID}/child-reports/sync-rework`, INSPECTING],
  ['PATCH', `/child-reports/${ID}`, INSPECTING],
  ['PATCH', `/child-reports/${ID}/serial-numbers/${ID}`, INSPECTING],
  ['GET', '/customers', STAFF],
  ['POST', '/customers', ADMIN],
  ['PATCH', `/customers/${ID}`, ADMIN],
  ['PATCH', `/customers/${ID}/active`, ADMIN],
  ['GET', `/customers/${ID}/logo`, LEADS],
  ['PUT', `/customers/${ID}/logo`, ADMIN],
  ['DELETE', `/customers/${ID}/logo`, ADMIN],
  ['DELETE', `/customers/${ID}`, ADMIN],
  ['GET', '/me/branding', CUSTOMER],
  ['GET', '/me/branding/logo', CUSTOMER],
  ['GET', '/equipment', STAFF],
  ['POST', '/equipment/categories', LEADS],
  ['PATCH', `/equipment/categories/${ID}`, LEADS],
  ['DELETE', `/equipment/categories/${ID}`, LEADS],
  ['POST', '/equipment/tools', LEADS],
  ['PATCH', `/equipment/tools/${ID}`, LEADS],
  ['DELETE', `/equipment/tools/${ID}`, LEADS],
  ['GET', '/inspection-reports', ALL],
  ['GET', '/inspection-reports/available-templates', INTAKE],
  ['POST', '/inspection-reports', INTAKE],
  ['GET', `/inspection-reports/${ID}`, ALL],
  ['PATCH', `/inspection-reports/${ID}`, STAFF],
  ['GET', `/inspection-reports/${ID}/delete-impact`, ADMIN],
  ['DELETE', `/inspection-reports/${ID}`, ADMIN],
  ['POST', `/inspection-reports/${ID}/attachments`, STAFF],
  ['DELETE', `/inspection-reports/${ID}/attachments/${ID}`, STAFF],
  ['POST', `/inspection-reports/${ID}/images`, STAFF],
  ['DELETE', `/inspection-reports/${ID}/images/${ID}`, STAFF],
  ['POST', `/inspection-reports/${ID}/approval-batches`, INSPECTING],
  ['POST', `/inspection-reports/${ID}/approval-batches/${ID}/approve`, LEADS],
  ['POST', `/inspection-reports/${ID}/approval-batches/${ID}/return`, LEADS],
  ['GET', `/inspection-reports/${ID}/approval-batches`, STAFF],
  ['GET', `/inspection-reports/${ID}/approval-batches/${ID}`, STAFF],
  ['GET', `/inspection-reports/${ID}/approval-progress`, STAFF],
  ['GET', `/inspection-reports/${ID}/serial-numbers`, ALL],
  ['POST', `/inspection-reports/${ID}/serial-numbers`, INTAKE],
  ['PATCH', `/serial-numbers/${ID}`, STAFF],
  ['DELETE', `/serial-numbers/${ID}`, INTAKE],
  ['GET', '/customer-signatures/pending', CUSTOMER],
  ['GET', `/inspection-reports/${ID}/signatures`, ALL],
  ['PUT', `/inspection-reports/${ID}/signatures/field`, CUSTOMER],
  ['GET', '/me/signature', INSPECTING],
  ['PUT', '/me/signature', INSPECTING],
  ['GET', '/metrics/reports', ADMIN],
  ['GET', '/templates', LEADS],
  ['POST', '/templates', LEADS],
  ['PATCH', `/templates/${ID}/approve`, ADMIN],
  ['PATCH', `/templates/${ID}/reject`, ADMIN],
  ['GET', `/templates/${ID}/definition`, LEADS],
  ['PUT', `/templates/${ID}/definition`, LEADS],
  ['PUT', `/templates/${ID}/draft`, LEADS],
  ['GET', `/templates/${ID}/delete-impact`, ADMIN],
  ['DELETE', `/templates/${ID}`, LEADS],
  ['PATCH', `/templates/${ID}/deprecate`, ADMIN],
  ['GET', '/users', ADMIN],
  ['POST', '/users', ADMIN],
  ['PATCH', `/users/${ID}/active`, ADMIN],
  ['PATCH', `/users/${ID}`, ADMIN],
  ['DELETE', `/users/${ID}`, ADMIN],
];

let as: Record<Role, string>;
beforeAll(async () => {
  as = await tokens();
  await ok(as.inspector, 'PUT', '/me/signature', imageForm());
});

describe.each(ROUTES)('%s %s', (method, path, allowed) => {
  const body = method === 'GET' || method === 'DELETE' ? undefined : {};

  it('needs a signed-in user', async () => {
    expect((await send(null, method, path, body)).status).toBe(401);
  });

  it(`is for ${allowed.join(', ')}`, async () => {
    const refused: Role[] = [];
    for (const role of ROLES) {
      const reply = await send(as[role], method, path, body);
      if (reply.status === 401 || reply.status === 403) refused.push(role);
    }
    expect(refused).toEqual(ROLES.filter((role) => !allowed.includes(role)));
  });
});

it('lets an inspector without a signature read but not write', async () => {
  const email = `unsigned${Date.now()}@example.test`;
  const password = 'password-for-tests';
  await ok(as.admin, 'POST', '/users', {
    email,
    name: 'Unsigned',
    role: 'INSPECTOR',
    password,
  });
  const unsigned = (await login(email, password)).accessToken;
  const read = await send(unsigned, 'GET', '/inspection-reports');
  const write = await send(unsigned, 'PATCH', `/serial-numbers/${ID}`, {});
  expect(read.status).toBe(200);
  expect([write.status, write.body.code]).toEqual([403, 'SIGNATURE_REQUIRED']);
});
