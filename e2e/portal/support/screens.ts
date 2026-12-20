import { expect, type Page } from '@playwright/test';

export async function openPipes(page: Page, area: string, reportId: string) {
  await page.goto(`/${area}/reports/${reportId}`);
  await page.getByRole('button', { name: /^Pipes/ }).click();
}

export const pipeRow = (page: Page, serial: string) =>
  page.getByRole('row').filter({ hasText: serial });

/** Opens a spreadsheet cell and enters a value: Wall is cell 1, Result cell 2. */
export async function typeInCell(
  page: Page,
  serial: string,
  column: 'wall' | 'result',
  value: string,
) {
  const cell = pipeRow(page, serial)
    .getByRole('cell')
    .nth(column === 'wall' ? 1 : 2);
  await cell.dblclick();
  if (column === 'result') {
    await cell.locator('select').selectOption(value);
  } else {
    await cell.locator('input, textarea').fill(value);
    await cell.locator('input, textarea').press('Enter');
  }
  await expect(cell).toContainText(value);
}

export const syncButton = (page: Page, name: RegExp) =>
  page.getByRole('banner').getByRole('button', { name });
