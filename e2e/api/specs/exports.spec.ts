/** Golden files: what each exported report contains at each stage. */
import ExcelJS from 'exceljs';
import { send } from '../support/api';
import type { Role } from '../support/config';
import { createWorld, imageForm, type World } from '../support/world';

let world: World;
beforeAll(async () => {
  world = await createWorld();
});

/** The file as text, with the values that differ on every run replaced. */
async function exported(role: Role, reportId: string) {
  const reply = await send(
    world.as[role],
    'GET',
    `/inspection-reports/${reportId}/export?format=xlsx`,
  );
  if (reply.status !== 200) return { status: reply.status };
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(reply.bytes as unknown as ArrayBuffer);
  const report = await world.report(reportId);
  const clean = (text: string) =>
    text
      .replaceAll(report.reportNumber, '<report>')
      .replaceAll(report.poNumber, '<po>')
      .replace(/\b\d{1,2}\/\d{1,2}\/\d{4}\b/g, '<date>');
  const sheet = book.worksheets[0] as ExcelJS.Worksheet;
  const rows: string[] = [];
  sheet.eachRow((line) => {
    const cells = [1, 2, 3].map((i) => String(line.getCell(i).value ?? ''));
    rows.push(clean(cells.join(' | ')));
  });
  return {
    name: clean(reply.filename ?? ''),
    images: sheet.getImages().length,
    rows,
  };
}

async function approved() {
  const id = await world.reportAt('IN_INSPECTION', ['SN-2', 'SN-1']);
  await world.inspect(id, ['PASS', 'SCRAP']);
  await world.move(id, 'PENDING_APPROVAL', 'inspector');
  await world.move(id, 'APPROVED');
  return id;
}

it('a new report without pipes, for staff', async () => {
  const id = await world.newReport([]);
  expect(await exported('receiver', id)).toMatchSnapshot();
});

it('a report in inspection, for staff and customer', async () => {
  const id = await world.reportAt('IN_INSPECTION');
  await world.inspect(id);
  expect(await exported('inspector', id)).toMatchSnapshot();
  expect(await exported('customer', id)).toMatchSnapshot();
});

it('an approved report', async () => {
  const id = await approved();
  expect(await exported('customer', id)).toMatchSnapshot();
});

it('a reopened report no longer shows its sign-off', async () => {
  const id = await approved();
  await world.move(id, 'IN_INSPECTION');
  expect(await exported('admin', id)).toMatchSnapshot();
  expect(await exported('customer', id)).toMatchSnapshot();
});

it('a parent with rework comes as several files', async () => {
  const id = await world.reportAt('IN_INSPECTION');
  await world.inspect(id, ['REWORK']);
  await send(
    world.as.inspector,
    'POST',
    `/inspection-reports/${id}/child-reports/sync-rework`,
  );
  const reply = await send(
    world.as.admin,
    'GET',
    `/inspection-reports/${id}/export?format=xlsx`,
  );
  expect(reply.status).toBe(200);
  expect(reply.filename).toMatch(/_DRAFT\.zip$/);
});

it('a customer signs an approved report, and only then', async () => {
  const sign = (role: Role, reportId: string) =>
    send(
      world.as[role],
      'PUT',
      `/inspection-reports/${reportId}/signatures/customerSignature`,
      imageForm(),
    );
  const open = await world.reportAt('IN_INSPECTION');
  expect((await sign('customer', open)).status).toBe(409);

  const id = await approved();
  expect((await sign('admin', id)).status).toBe(403);
  expect((await sign('customer', id)).status).toBe(200);
  expect(await exported('customer', id)).toMatchSnapshot();

  await world.move(id, 'IN_INSPECTION');
  expect(await exported('admin', id)).toMatchSnapshot();
});
