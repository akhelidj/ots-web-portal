/** Tokens, accounts and repeated requests. */
import { login, ok, send } from '../support/api';
import { ACCOUNTS } from '../support/config';

let admin: string;
beforeAll(async () => {
  admin = (await login(...ACCOUNTS.admin)).accessToken;
});

let counter = 0;
async function newUser() {
  const email = `net${Date.now()}-${++counter}@example.test`;
  const password = 'password-for-tests';
  const user = await ok(admin, 'POST', '/users', {
    email,
    name: 'Temp',
    role: 'RECEIVER',
    password,
  });
  return { id: user.id as string, email, password };
}

const refresh = (refreshToken: string) =>
  send(null, 'POST', '/auth/refresh', { refreshToken });
const signIn = (email: string, password: string) =>
  send(null, 'POST', '/auth/login', { email, password });

it('refuses a wrong password', async () => {
  expect((await signIn(ACCOUNTS.admin[0], 'nope-nope')).status).toBe(401);
});

it('accepts a refresh token only once', async () => {
  const { email, password } = await newUser();
  const first = await login(email, password);
  const rotated = await refresh(first.refreshToken);
  expect(rotated.status).toBe(201);
  expect((await refresh(first.refreshToken)).status).toBe(401);
  expect((await refresh(rotated.body.refreshToken)).status).toBe(201);
});

it('ends the refresh token on sign out', async () => {
  const { email, password } = await newUser();
  const { refreshToken } = await login(email, password);
  await ok(null, 'POST', '/auth/logout', { refreshToken });
  expect((await refresh(refreshToken)).status).toBe(401);
});

it('locks a deactivated account out', async () => {
  const { id, email, password } = await newUser();
  const session = await login(email, password);
  await ok(admin, 'PATCH', `/users/${id}/active`, { isActive: false });
  expect((await signIn(email, password)).status).toBe(401);
  expect((await refresh(session.refreshToken)).status).toBe(401);
  const me = await send(session.accessToken, 'GET', '/auth/me');
  expect(me.status).toBe(401);
});

it('changes the password', async () => {
  const { email, password } = await newUser();
  const session = await login(email, password);
  await ok(session.accessToken, 'POST', '/auth/change-password', {
    currentPassword: password,
    newPassword: 'another-password',
  });
  expect((await signIn(email, password)).status).toBe(401);
  expect((await signIn(email, 'another-password')).status).toBe(201);
});

it('runs a repeated request once', async () => {
  const name = `Once ${Date.now()}`;
  const headers = { 'idempotency-key': `net-${Date.now()}` };
  const first = await ok(admin, 'POST', '/customers', { name }, headers);
  const second = await ok(admin, 'POST', '/customers', { name }, headers);
  expect(second.id).toBe(first.id);
  const list = await ok(admin, 'GET', '/customers');
  const rows = list.items ?? list;
  expect(rows.filter((c: { name: string }) => c.name === name)).toHaveLength(1);
});
