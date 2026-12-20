/** Builds what a test needs (templates, reports, pipes) through the public API only. */
import { deflateSync } from 'node:zlib';
import ExcelJS from 'exceljs';
import { ok, send, tokens } from './api';
import type { Role } from './config';

export type World = Awaited<ReturnType<typeof createWorld>>;

function png(): Buffer {
  const crc = (bytes: Buffer) => {
    let c = ~0;
    for (const x of bytes) {
      c ^= x;
      for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return ~c >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const content = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(content));
    return Buffer.concat([length, content, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(240, 0);
  header.writeUInt32BE(60, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.alloc((240 * 3 + 1) * 60))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function imageForm(): FormData {
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(png())], { type: 'image/png' }),
    's.png',
  );
  return form;
}

const HEADER: [token: string, label: string, role: string][] = [
  ['customer', 'Customer', 'customer'],
  ['reportNumber', 'Report', 'reportNumber'],
  ['poNumber', 'PO', 'poNumber'],
  ['inspector', 'Inspector', 'inspector'],
  ['supervisor', 'Supervisor', 'supervisor'],
  ['inspectionDate', 'Inspection date', 'inspectionDate'],
  ['inspectorSignature', 'Inspector signature', 'inspectorSignature'],
  ['inspectorDate', 'Inspector date', 'inspectorSignatureDate'],
  ['supervisorSignature', 'Supervisor signature', 'supervisorSignature'],
  ['supervisorDate', 'Supervisor date', 'supervisorSignatureDate'],
];

async function workbook(): Promise<Blob> {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Report');
  for (const [token, label] of HEADER) sheet.addRow([label, `{{${token}}}`]);
  sheet.addRow(['Customer signature', '{{customerSignature}}']);
  sheet.addRow(['Signed by', '{{customerName}}']);
  sheet.addRow(['Signed on', '{{customerDate}}']);
  sheet.addRow(['Serial', 'Wall', 'Result']);
  sheet.addRow(['{{sn}}', '{{wall}}', '{{result}}']);
  return new Blob([new Uint8Array(await book.xlsx.writeBuffer())]);
}

export const DEFINITION = {
  displayName: 'Safety net',
  region: { marker: '{{sn}}' },
  disposition: { field: 'result', requiredForApproval: true },
  fields: [
    ...HEADER.map(([token, label, role]) => ({
      token: `{{${token}}}`,
      label,
      type: 'text',
      required: false,
      scope: 'header',
      role,
    })),
    {
      token: '{{customerSignature}}',
      label: 'Customer signature',
      type: 'signature',
      signer: 'CUSTOMER',
      signerNameToken: '{{customerName}}',
      signDateToken: '{{customerDate}}',
      required: false,
      scope: 'header',
    },
    {
      token: '{{sn}}',
      label: 'Serial',
      type: 'text',
      required: true,
      scope: 'item',
      role: 'serialNumber',
    },
    {
      token: '{{wall}}',
      label: 'Wall',
      type: 'text',
      required: false,
      scope: 'item',
    },
    {
      token: '{{result}}',
      label: 'Result',
      type: 'select',
      options: ['PASS', 'REWORK', 'SCRAP', 'HOLD'],
      required: true,
      scope: 'item',
    },
  ],
  reworkRule: {
    field: 'result',
    equals: 'REWORK',
    childType: 'REWORK',
    reportNumberSuffix: '-RW',
  },
};

export async function createWorld() {
  const as: Record<Role, string> = await tokens();
  for (const role of ['admin', 'supervisor', 'inspector'] as const) {
    await ok(as[role], 'PUT', '/me/signature', imageForm());
  }
  const customers = await ok(as.admin, 'GET', '/customers');
  const customerId: string = (customers.items ?? customers).find(
    (c: { name: string }) => c.name === 'Noble Corporation',
  ).id;

  let counter = 0;
  const unique = (prefix: string) =>
    `${prefix}_${Date.now().toString(36)}_${++counter}`.toUpperCase();

  async function uploadTemplate(key: string, by: Role = 'admin') {
    const form = new FormData();
    form.append('file', await workbook(), 'template.xlsx');
    form.append('templateKey', key);
    form.append('changeNote', 'safety net');
    return ok(as[by], 'POST', '/templates', form);
  }
  const define = (id: string, by: Role = 'admin') =>
    ok(as[by], 'PUT', `/templates/${id}/definition`, DEFINITION);

  const templateKey = unique('NET');
  await define((await uploadTemplate(templateKey)).id);

  const report = (id: string) =>
    ok(as.admin, 'GET', `/inspection-reports/${id}`);
  const pipes = async (reportId: string) => {
    const list = await ok(
      as.admin,
      'GET',
      `/inspection-reports/${reportId}/serial-numbers`,
    );
    return list.items ?? list;
  };

  async function move(
    reportId: string,
    toStatus: string,
    by: Role = 'admin',
    reason = 'safety net',
  ) {
    const { version } = await report(reportId);
    return ok(as[by], 'POST', `/inspection-reports/${reportId}/transitions`, {
      toStatus,
      version,
      reason,
    });
  }

  /** Like `move`, but returns the reply instead of failing on a refusal. */
  async function tryMove(
    reportId: string,
    toStatus: string,
    by: Role = 'admin',
    reason = 'safety net',
  ) {
    const { version } = await report(reportId);
    return send(as[by], 'POST', `/inspection-reports/${reportId}/transitions`, {
      toStatus,
      version,
      reason,
    });
  }

  async function newReport(serials: string[] = ['SN-1']) {
    const created = await ok(as.admin, 'POST', '/inspection-reports', {
      customerId,
      poNumber: unique('PO'),
      templateKey,
    });
    if (serials.length) {
      await ok(
        as.admin,
        'POST',
        `/inspection-reports/${created.id}/serial-numbers`,
        {
          items: serials.map((serialNumber, i) => ({
            clientRef: String(i),
            serialNumber,
          })),
        },
      );
    }
    return created.id as string;
  }

  async function inspect(reportId: string, results: string[] = []) {
    const list = await pipes(reportId);
    for (const [index, pipe] of list.entries()) {
      await ok(as.inspector, 'PATCH', `/serial-numbers/${pipe.id}`, {
        version: pipe.version,
        inspectionData: { wall: '0.362', result: results[index] ?? 'PASS' },
      });
    }
  }

  const PATH = [
    'DRAFT',
    'RECEIVED',
    'READY_FOR_CLEANING',
    'READY_FOR_INSPECTION',
    'IN_INSPECTION',
    'PENDING_APPROVAL',
    'APPROVED',
    'CLOSED',
  ];

  /** Sends every pipe for approval and approves the batch: the report becomes Approved. */
  async function approvePipes(reportId: string) {
    const ids: string[] = (await pipes(reportId)).map(
      (p: { id: string }) => p.id,
    );
    const submitted = await submit(reportId, ids);
    return ok(
      as.admin,
      'POST',
      `/inspection-reports/${reportId}/approval-batches/${submitted.batch.id}/approve`,
      {
        batchVersion: submitted.batch.version,
        reportVersion: submitted.updatedReport.version,
      },
    );
  }

  /** A new report walked to `status` by the legal moves. */
  async function reportAt(status: string, serials: string[] = ['SN-1']) {
    const id = await newReport(serials);
    const target = status === 'ON_HOLD' ? 'IN_INSPECTION' : status;
    for (const next of PATH.slice(1, PATH.indexOf(target) + 1)) {
      if (next === 'PENDING_APPROVAL') await inspect(id);
      // Pipes must all be approved first, which approves the report with them.
      if (next === 'APPROVED') await approvePipes(id);
      else await move(id, next);
    }
    if (status === 'ON_HOLD') await move(id, 'ON_HOLD');
    return id;
  }

  /** Sends pipes for approval; returns the batch and the report's new version. */
  async function submit(
    reportId: string,
    serialNumberIds: string[],
    childReportId?: string,
  ) {
    const { version } = await report(reportId);
    return ok(
      as.inspector,
      'POST',
      `/inspection-reports/${reportId}/approval-batches`,
      { serialNumberIds, reportVersion: version, childReportId },
    );
  }

  return {
    as,
    customerId,
    templateKey,
    unique,
    uploadTemplate,
    define,
    report,
    pipes,
    move,
    tryMove,
    approvePipes,
    newReport,
    inspect,
    reportAt,
    submit,
  };
}
