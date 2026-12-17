/** The daily work, done with the mouse and keyboard. */
import { expect, test, type Page } from '@playwright/test';
import { ACCOUNTS } from '../../api/support/config';
import { createWorld, type World } from '../../api/support/world';
import { openPipes, typeInCell } from '../support/screens';
import { signInAs } from '../support/session';

let world: World;
test.beforeAll(async () => {
  world = await createWorld();
});

async function signIn(page: Page, email: string, password: string) {
  await page.goto('/login');
  await page.getByLabel('Email address').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('a wrong password stays on the sign-in page', async ({ page }) => {
  await signIn(page, ACCOUNTS.admin[0], 'not-the-password');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/login/);
});

test('a first sign-in asks for a new password', async ({ page }) => {
  await signIn(page, ...ACCOUNTS.receiver);
  await expect(page).toHaveURL(/change-password/);
});

for (const role of ['INSPECTOR', 'SUPERVISOR', 'RECEIVER', 'ADMIN'] as const) {
  test(`${role.toLowerCase()} lands in their own area`, async ({ page }) => {
    await signInAs(page, world, role);
    await expect(page).toHaveURL(new RegExp(`/${role.toLowerCase()}/`));
  });
}

test('a receiver creates a report', async ({ page }) => {
  await signInAs(page, world, 'RECEIVER');
  await page.goto('/receiver/reports/create');
  const po = world.unique('SCREEN');
  await page
    .getByLabel('Customer *')
    .selectOption({ label: 'Noble Corporation' });
  await page.getByLabel('PO Number *').fill(po);
  await page.getByLabel('Template *').selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create Report' }).click();
  await expect(page.getByRole('row').filter({ hasText: po })).toContainText(
    'DRAFT',
  );
});

test('an inspector inspects and submits, a supervisor approves', async ({
  page,
  browser,
}) => {
  const id = await world.reportAt('IN_INSPECTION', ['SN-1']);
  await signInAs(page, world, 'INSPECTOR');
  await openPipes(page, 'inspector', id);
  await typeInCell(page, 'SN-1', 'wall', '0.362');
  await typeInCell(page, 'SN-1', 'result', 'PASS');
  await expect
    .poll(async () => (await world.pipes(id))[0].inspectionData)
    .toMatchObject({ wall: '0.362', result: 'PASS' });

  await page
    .getByRole('checkbox', { name: 'Select eligible for approval' })
    .check();
  await page.getByRole('button', { name: 'Submit 1 for Approval' }).click();
  await expect
    .poll(async () => (await world.pipes(id))[0].approvalStatus)
    .toBe('SUBMITTED_FOR_APPROVAL');

  const supervisor = await (await browser.newContext()).newPage();
  await signInAs(supervisor, world, 'SUPERVISOR');
  await supervisor.goto(`/supervisor/reports/${id}`);
  await supervisor.getByRole('button', { name: /^Approvals/ }).click();
  await supervisor
    .getByRole('button', { name: /^Approve/ })
    .first()
    .click();
  await expect
    .poll(async () => (await world.report(id)).status)
    .toBe('APPROVED');
});

test('a customer opens their approved report', async ({ page }) => {
  const id = await world.reportAt('IN_INSPECTION', ['SN-9']);
  await world.inspect(id);
  await world.move(id, 'PENDING_APPROVAL');
  await world.move(id, 'APPROVED');
  const { reportNumber } = await world.report(id);

  await signInAs(page, world, 'CUSTOMER');
  await page.goto(`/customer/reports/${id}`);
  await expect(page.getByText(reportNumber).first()).toBeVisible();
});
