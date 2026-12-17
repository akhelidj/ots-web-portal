import type { Page } from '@playwright/test';
import { login, ok } from '../../api/support/api';
import { imageForm, type World } from '../../api/support/world';

/**
 * A new user who is past the forced password change, signed in on the page.
 * Returns their API token, for checking what reached the server.
 */
export async function signInAs(
  page: Page,
  world: World,
  role: 'INSPECTOR' | 'SUPERVISOR' | 'RECEIVER' | 'ADMIN' | 'CUSTOMER',
) {
  const email = `screen.${world.unique('u').toLowerCase()}@example.test`;
  const first = 'password-for-tests';
  const password = 'password-for-screens';
  await ok(world.as.admin, 'POST', '/users', {
    email,
    name: 'Screen User',
    role,
    password: first,
    ...(role === 'CUSTOMER' ? { customerId: world.customerId } : {}),
  });
  const session = await login(email, first);
  await ok(session.accessToken, 'POST', '/auth/change-password', {
    currentPassword: first,
    newPassword: password,
  });
  const token = (await login(email, password)).accessToken;
  if (role !== 'RECEIVER' && role !== 'CUSTOMER') {
    await ok(token, 'PUT', '/me/signature', imageForm());
  }

  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  return token;
}
