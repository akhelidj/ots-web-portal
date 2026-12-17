/** Working without a connection, and what happens when it comes back. */
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { ok } from '../../api/support/api';
import { createWorld, type World } from '../../api/support/world';
import { openPipes, pipeRow, syncButton, typeInCell } from '../support/screens';
import { signInAs } from '../support/session';

let world: World;
test.beforeAll(async () => {
  world = await createWorld();
});

const FAILED = /Sync error|could not|attention/i;

const mark = (page: Page, name: string) =>
  pipeRow(page, 'SN-1').getByRole('img', { name, exact: true });

/** An inspector looking at a one-pipe report, then cut off from the network. */
async function offlineOnReport(page: Page, context: BrowserContext) {
  const id = await world.reportAt('IN_INSPECTION', ['SN-1']);
  await signInAs(page, world, 'INSPECTOR');
  await openPipes(page, 'inspector', id);
  await expect(mark(page, 'Synced')).toBeVisible();
  await context.setOffline(true);
  await expect(syncButton(page, /Offline/)).toBeVisible();
  const [pipe] = await world.pipes(id);
  return { id, pipeId: pipe.id as string };
}

const onServer = async (id: string) =>
  (await world.pipes(id))[0].inspectionData;

/** Someone else saves the same pipe while this device is offline. */
async function changeElsewhere(id: string) {
  const [pipe] = await world.pipes(id);
  await ok(world.as.admin, 'PATCH', `/serial-numbers/${pipe.id}`, {
    version: pipe.version,
    inspectionData: { wall: '0.111', result: 'PASS' },
  });
}

/** Counts the saves of this pipe that leave the browser. */
function countSaves(page: Page, pipeId: string) {
  const saves = { count: 0 };
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().includes(pipeId)) {
      saves.count++;
    }
  });
  return saves;
}

/** The server answers 403 to this one call from now on. */
const refuse = (context: BrowserContext, pattern: string, method: string) =>
  context.route(pattern, (route) =>
    route.request().method() === method
      ? route.fulfill({ status: 403, json: { message: 'Refused' } })
      : route.fallback(),
  );

test('keeps an unsent change when the server list no longer has the record', async ({
  page,
  context,
}) => {
  const name = world.unique('GONE');
  const customer = await ok(world.as.admin, 'POST', '/customers', { name });
  await signInAs(page, world, 'ADMIN');
  await page.goto('/admin/customers');
  const row = page.getByRole('row').filter({ hasText: name });
  await expect(row).toBeVisible();

  await context.setOffline(true);
  await row.getByRole('button', { name: /edit/i }).click();
  await page.locator('#e-phone').fill('555-0100');
  await page.locator('#e-phone').press('Enter');
  await ok(world.as.admin, 'DELETE', `/customers/${customer.id}`);
  await refuse(context, `**/__api/customers/${customer.id}`, 'PATCH');
  const refused = page.waitForResponse((reply) => reply.status() === 403);
  await context.setOffline(false);
  await refused;

  const listed = page.waitForResponse(
    (reply) =>
      reply.url().endsWith('/__api/customers') &&
      reply.request().method() === 'GET',
  );
  await page.reload();
  await listed;
  await page.waitForTimeout(2000);
  await expect(row).toBeVisible();
});

test('keeps an offline entry and sends it on reconnection', async ({
  page,
  context,
}) => {
  const { id } = await offlineOnReport(page, context);
  await typeInCell(page, 'SN-1', 'wall', '0.500');
  await expect(mark(page, 'Waiting to sync')).toBeVisible();
  await context.setOffline(false);
  await expect.poll(() => onServer(id)).toMatchObject({ wall: '0.500' });
  await expect(mark(page, 'Synced')).toBeVisible();
});

test('shows a conflict instead of overwriting or retrying', async ({
  page,
  context,
}) => {
  const { id, pipeId } = await offlineOnReport(page, context);
  await typeInCell(page, 'SN-1', 'wall', '0.500');
  await changeElsewhere(id);
  const saves = countSaves(page, pipeId);
  await context.setOffline(false);

  await expect(mark(page, 'Sync conflict')).toBeVisible();
  await page.getByRole('link', { name: 'Resolve conflicts' }).click();
  await expect(page.getByTestId('conflict-card')).toContainText('SN-1');
  await syncButton(page, FAILED).click();
  await page.waitForTimeout(3000);
  expect(saves.count).toBe(1);
  expect(await onServer(id)).toMatchObject({ wall: '0.111' });
});

test('holds later changes behind a conflict', async ({ page, context }) => {
  const { id, pipeId } = await offlineOnReport(page, context);
  await typeInCell(page, 'SN-1', 'wall', '0.500');
  await typeInCell(page, 'SN-1', 'result', 'SCRAP');
  await changeElsewhere(id);
  const saves = countSaves(page, pipeId);
  await context.setOffline(false);

  await expect(mark(page, 'Sync conflict')).toBeVisible();
  await page.getByRole('link', { name: 'Resolve conflicts' }).click();
  await expect(page.getByTestId('conflict-card')).toContainText(
    'waiting behind this one',
  );
  expect(saves.count).toBe(1);
  expect(await onServer(id)).toMatchObject({ wall: '0.111', result: 'PASS' });
});

test('does not show a refused entry as saved', async ({ page, context }) => {
  const { id, pipeId } = await offlineOnReport(page, context);
  await typeInCell(page, 'SN-1', 'wall', '0.500');
  await refuse(context, `**/__api/serial-numbers/${pipeId}`, 'PATCH');
  const saves = countSaves(page, pipeId);
  const refused = page.waitForResponse((reply) => reply.status() === 403);
  await context.setOffline(false);
  await refused;
  // Another reconnection must not send it again.
  await context.setOffline(true);
  await expect(syncButton(page, /Offline/)).toBeVisible();
  await context.setOffline(false);
  await page.waitForTimeout(3000);

  await expect(mark(page, 'Waiting to sync')).toHaveCount(0);
  await page.waitForTimeout(2000);
  await expect(mark(page, 'Synced')).toHaveCount(0);
  expect(saves.count).toBe(1);
  expect((await onServer(id))?.wall).toBeUndefined();

  // The refusal is not forgotten: it waits for the user's decision.
  await page.getByTestId('hdr-resolve-conflicts').click();
  await expect(page.getByTestId('conflict-card')).toHaveCount(1);
});

test('drops the pending label when a status change is refused', async ({
  page,
  context,
}) => {
  const { id } = await offlineOnReport(page, context);
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: /Hold/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('waiting');
  await dialog.getByRole('button', { name: 'Confirm' }).click();
  const pending = page.getByText(/pending sync/);
  await expect(pending).toBeVisible();

  await refuse(
    context,
    `**/__api/inspection-reports/${id}/transitions`,
    'POST',
  );
  const refused = page.waitForResponse((reply) => reply.status() === 403);
  await context.setOffline(false);
  await refused;
  await expect(pending).toHaveCount(0);
  expect((await world.report(id)).status).toBe('IN_INSPECTION');

  const { reportNumber } = await world.report(id);
  await page.getByRole('link', { name: 'Back to reports' }).click();
  await expect(
    page.getByRole('row').filter({ hasText: reportNumber }),
  ).toContainText('ERROR');
});

test('does not overwrite the other entry when edited after a conflict', async ({
  page,
  context,
}) => {
  const { id, pipeId } = await offlineOnReport(page, context);
  await typeInCell(page, 'SN-1', 'wall', '0.500');
  await changeElsewhere(id);
  await context.setOffline(false);
  await expect(mark(page, 'Sync conflict')).toBeVisible();

  const saves = countSaves(page, pipeId);
  await typeInCell(page, 'SN-1', 'result', 'SCRAP');
  await page.waitForTimeout(3000);
  expect(saves.count).toBe(0);
  expect(await onServer(id)).toMatchObject({ wall: '0.111', result: 'PASS' });
  await expect(mark(page, 'Sync conflict')).toBeVisible();

  // Dropping the first edit must not send the later one unchecked.
  await page.getByRole('link', { name: 'Resolve conflicts' }).click();
  const card = page.getByTestId('conflict-card');
  await expect(card).toContainText('waiting behind this one');
  await page.getByRole('button', { name: "Use the server's version" }).click();
  // It is refused as a new conflict, for the user to decide again.
  await expect(syncButton(page, FAILED)).toBeVisible();
  expect(await onServer(id)).toMatchObject({ wall: '0.111', result: 'PASS' });
  // Leave and come back: the open page does not refresh its list.
  await page.getByRole('link', { name: 'Help' }).click();
  await page.getByRole('link', { name: 'Resolve conflicts' }).click();
  await expect(card).toHaveCount(1);
});
