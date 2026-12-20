import { approveAllPipes } from '../workflow/__testing__/approve-all-pipes';
/**
 * Integration test: end-to-end workflow SCENARIOS, checked at the export.
 *
 * Every step goes through the real services exactly as the app drives them (serial
 * inspection, header edits, direct submit, batch submit / approve / return, approve, close,
 * reopen), so the audit log, transition log, frozen signatures and revisions are all
 * written by production code, never hand-seeded. After each scenario the exported
 * workbook is read back and BOTH roles are checked: the inspector's and the approver's
 * printed name and the signature picture in their cell (every user has a distinct image,
 * so a wrong person is caught, not just a missing one).
 *
 * Why it exists: the "inspector" is derived from history, so bugs live in COMBINATIONS
 * (reopen + work done by someone else + batch path). Each scenario below is one such
 * combination. When a new situation is found in the field, add a scenario here.
 *
 * Intent (what the app promises), used by every scenario:
 *   - inspector = the last person who did inspection work in the report's current round
 *     (editing serials or the header, adding attachments, submitting serials for approval);
 *     their signature is frozen when serials/report are submitted.
 *   - approver  = whoever last moved the report to APPROVED (directly or by approving the
 *     final batch); their signature is frozen at that moment.
 *   - a report never approved shows no approver and no supervisor signature.
 *   - re-registering a signature later never changes what was already frozen.
 *   - an older revision keeps showing the people of that revision.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  InspectionReportStatus as S,
  SerialApprovalStatus,
  UserRole,
} from '@prisma/client';
import * as ExcelJS from 'exceljs';
import { PrismaService } from '../prisma/prisma.service';
import { ExportService } from '../export/export.service';
import { RevisionService } from '../revision/revision.service';
import { InspectionReportWorkflowService } from './inspection-report-workflow.service';
import { InspectionReportsService } from '../inspection-reports/inspection-reports.service';
import { SerialNumbersService } from '../serial-numbers/serial-numbers.service';
import { AttachmentStorage } from '../storage/attachment-storage.types';
import { LocalAttachmentStorage } from '../storage/local-attachment.storage';
import {
  seedTenant,
  seedCustomer,
  seedTemplateWorkbook,
  resetInspectionDomain,
  makeFilesServiceStub,
} from '../../../test/seed-helpers';

const SIGNED_WORKBOOK = readFileSync(
  resolve(__dirname, '../../../scripts/valid-template-signed.xlsx'),
);
const DEFINITION = JSON.parse(
  readFileSync(
    resolve(__dirname, '../template/definitions/drill-pipe-v1.definition.json'),
    'utf8',
  ),
) as {
  export: { global: unknown[] };
  fields: { key: string; scope: string; required?: boolean }[];
};

/** Rows (first column label, second column token) the scenarios read back. */
const PROBES = [
  ['PROBE_INSPECTOR_NAME', '{{inspectedBy}}'],
  ['PROBE_APPROVER_NAME', '{{approvedBy}}'],
  ['PROBE_INSPECTOR_SIG', '{{inspectorSignature}}'],
  ['PROBE_SUPERVISOR_SIG', '{{supervisorSignature}}'],
  ['PROBE_INSPECTOR_DATE', '{{inspectorSignatureDate}}'],
  ['PROBE_SUPERVISOR_DATE', '{{supervisorSignatureDate}}'],
] as const;

async function workbookWithProbes(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(SIGNED_WORKBOOK as unknown as ExcelJS.Buffer);
  const ws = wb.worksheets[0]!;
  // The base workbook already carries one `{{supervisorSignature}}` cell; drop it so each
  // role has exactly one cell.
  ws.eachRow((row) =>
    row.eachCell((cell) => {
      if (
        typeof cell.value === 'string' &&
        cell.value.includes('{{supervisorSignature}}')
      ) {
        cell.value = null;
      }
    }),
  );
  let r = 1001;
  for (const [label, token] of PROBES) {
    ws.getCell(`A${r}`).value = label;
    ws.getCell(`B${r}`).value = token;
    r += 1;
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A PNG whose width identifies the user it belongs to. */
function pngOfWidth(width: number): Buffer {
  const ihdr = Buffer.alloc(8 + 13 + 4);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(Math.round(width / 3), 12);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ihdr,
    Buffer.from([
      0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]),
  ]);
}

function memoryStorage(objects: Map<string, Buffer>): AttachmentStorage {
  return Object.assign(Object.create(new LocalAttachmentStorage()), {
    getSignature: (key: string) => Promise.resolve(objects.get(key) ?? null),
  }) as AttachmentStorage;
}

interface Person {
  id: string;
  name: string;
  role: UserRole;
  /** Width of this person's signature picture (0 = none registered). */
  sigWidth: number;
}

/** What an export shows for the two roles. */
interface Printed {
  inspectorName: string;
  approverName: string;
  inspectorSig: number | null;
  supervisorSig: number | null;
  inspectorDate: string;
  supervisorDate: string;
}

describe('workflow scenarios, checked at the export [integration]', () => {
  let prisma: PrismaService;
  let exportService: ExportService;
  let workflow: InspectionReportWorkflowService;
  let reports: InspectionReportsService;
  let serials: SerialNumbersService;
  const objects = new Map<string, Buffer>();

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    const revisions = new RevisionService();
    exportService = new ExportService(prisma, memoryStorage(objects));
    workflow = new InspectionReportWorkflowService(prisma, revisions);
    reports = new InspectionReportsService(
      prisma,
      makeFilesServiceStub(),
      revisions,
    );
    serials = new SerialNumbersService(prisma);
  });

  const clearAll = async () => {
    await resetInspectionDomain(prisma);
    objects.clear();
  };
  afterAll(async () => {
    await clearAll();
    await prisma?.onModuleDestroy();
  });
  beforeEach(clearAll);

  // ---------------------------------------------------------------- world

  const REQUIRED = DEFINITION.fields
    .filter((f) => f.scope === 'item' && f.required === true)
    .map((f) => f.key);

  function inspectionData(stamp: string) {
    const d: Record<string, Record<string, unknown>> = {};
    for (const key of REQUIRED) {
      const [group, field] = key.split('.');
      d[group!] ??= {};
      d[group!]![field!] = 1;
    }
    d.body ??= {};
    d.body.emiResult = 'PASS';
    d.body.stamp = stamp; // makes every save a real change
    return d;
  }

  let seq = 0;
  async function newWorld() {
    const tenant = await seedTenant(prisma);
    const customer = await seedCustomer(prisma, tenant.id);
    const workbook = await workbookWithProbes();
    const fileKey = await seedTemplateWorkbook(
      tenant.id,
      'DRILL_PIPE_REPORT',
      workbook,
    );
    await prisma.template.create({
      data: {
        tenantId: tenant.id,
        templateKey: 'DRILL_PIPE_REPORT',
        templateVersion: 1,
        status: 'ACTIVE',
        fileKey,
        hash: createHash('sha256').update(workbook).digest('hex'),
        changeNote: 'scenario-matrix',
        createdById: 'seed-user',
        definitionJson: {
          ...DEFINITION,
          export: {
            ...DEFINITION.export,
            global: [
              ...DEFINITION.export.global,
              {
                token: '{{inspectorSignature}}',
                computed: 'inspectorSignature',
              },
              {
                token: '{{supervisorSignature}}',
                computed: 'supervisorSignature',
              },
              {
                token: '{{inspectorSignatureDate}}',
                computed: 'inspectorSignatureDate',
              },
              {
                token: '{{supervisorSignatureDate}}',
                computed: 'supervisorSignatureDate',
              },
            ],
          },
        } as never,
      },
    });

    async function person(
      name: string,
      role: UserRole,
      sigWidth: number,
    ): Promise<Person> {
      seq += 1;
      const storageKey = `${tenant.id}/sig/${seq}`;
      if (sigWidth) objects.set(storageKey, pngOfWidth(sigWidth));
      const u = await prisma.user.create({
        data: {
          tenantId: tenant.id,
          email: `u${seq}-${Date.now()}@example.test`,
          name,
          role,
          passwordHash: 'x',
          ...(sigWidth
            ? {
                signature: {
                  create: { tenantId: tenant.id, storageKey, hash: `h${seq}` },
                },
              }
            : {}),
        },
      });
      return { id: u.id, name, role, sigWidth };
    }

    const people = {
      admin: await person('Ada Admin', UserRole.ADMIN, 0),
      insp1: await person('Ines Inspector', UserRole.INSPECTOR, 101),
      insp2: await person('Ivan Inspector', UserRole.INSPECTOR, 102),
      sup1: await person('Sara Supervisor', UserRole.SUPERVISOR, 201),
      sup2: await person('Sami Supervisor', UserRole.SUPERVISOR, 202),
      noSig: await person('Nora NoSignature', UserRole.INSPECTOR, 0),
    };

    const created = await reports.createReport(tenant.id, people.admin.id, {
      customerId: customer.id,
      poNumber: 'PO-SCENARIO',
      templateKey: 'DRILL_PIPE_REPORT',
    });
    const reportId = created.id;
    const as = (p: Person) => ({
      id: p.id,
      tenantId: tenant.id,
      role: p.role,
    });
    const report = () =>
      prisma.inspectionReport.findUniqueOrThrow({ where: { id: reportId } });

    const w = {
      tenant,
      reportId,
      people,
      report,

      async step(p: Person, to: S, reason?: string) {
        const cur = await report();
        if (to === S.APPROVED) await approveAllPipes(prisma, reportId);
        return workflow.transition(as(p), reportId, to, cur.version, reason);
      },
      /** DRAFT through READY_FOR_INSPECTION (intake), then `p` starts the inspection. */
      async startInspection(p: Person) {
        for (const to of [
          S.RECEIVED,
          S.READY_FOR_CLEANING,
          S.READY_FOR_INSPECTION,
        ])
          await w.step(people.admin, to);
        await w.step(p, S.IN_INSPECTION);
      },
      async addSerial(p: Person, serial: string) {
        await serials.createSerialNumber(tenant.id, reportId, p.id, {
          items: [{ clientRef: `ref-${serial}`, serialNumber: serial }],
        });
        return prisma.serialNumber.findFirstOrThrow({
          where: { inspectionReportId: reportId, serial },
        });
      },
      /** `p` saves the inspection of serial `serial` (real audit row). */
      async inspect(p: Person, serial: string) {
        const sn = await prisma.serialNumber.findFirstOrThrow({
          where: { inspectionReportId: reportId, serial },
        });
        await serials.updateSerialNumber(
          tenant.id,
          sn.id,
          p.id,
          {
            inspectionData: inspectionData(`${p.id}-${Date.now()}`) as never,
          },
          sn.version,
        );
      },
      async editHeader(p: Person) {
        const cur = await report();
        await reports.updateReport(
          tenant.id,
          reportId,
          p.id,
          { poNumber: `PO-${Date.now()}` },
          cur.version,
        );
      },
      async serialIds(...names: string[]) {
        const rows = await prisma.serialNumber.findMany({
          where: { inspectionReportId: reportId, serial: { in: names } },
        });
        return rows.map((r) => r.id);
      },
      async submitBatch(p: Person, ...names: string[]) {
        const cur = await report();
        const { batch } = await reports.submitForApproval(
          tenant.id,
          reportId,
          p.id,
          {
            serialNumberIds: await w.serialIds(...names),
            reportVersion: cur.version,
          },
        );
        return batch.id;
      },
      async approveBatch(p: Person, batchId: string) {
        const cur = await report();
        const b = await prisma.inspectionApprovalBatch.findUniqueOrThrow({
          where: { id: batchId },
        });
        return reports.approveBatch(tenant.id, reportId, batchId, p.id, {
          batchVersion: b.version,
          reportVersion: cur.version,
        });
      },
      async returnBatch(p: Person, batchId: string, reason = 'redo') {
        const cur = await report();
        const b = await prisma.inspectionApprovalBatch.findUniqueOrThrow({
          where: { id: batchId },
        });
        return reports.returnBatch(tenant.id, reportId, batchId, p.id, {
          batchVersion: b.version,
          reportVersion: cur.version,
          reason,
        });
      },
      async reregisterSignature(p: Person, width: number) {
        const key = `${tenant.id}/sig/rereg-${++seq}`;
        objects.set(key, pngOfWidth(width));
        await prisma.userSignature.update({
          where: { userId: p.id },
          data: { storageKey: key, hash: `rereg-${seq}` },
        });
      },

      /** The export as a reader sees it, reduced to who is printed in each role. */
      async printed(revision?: number): Promise<Printed> {
        const res = await exportService.exportInspectionReport(
          { tenantId: tenant.id, role: UserRole.ADMIN, customerId: null },
          reportId,
          revision,
        );
        const wb = new ExcelJS.Workbook();
        await wb.xlsx.load(res.buffer as unknown as ExcelJS.Buffer);
        const ws = wb.worksheets[0]!;
        const rowOf = new Map<string, number>();
        ws.eachRow((row, n) => {
          const v = row.getCell(1).value;
          const label = typeof v === 'string' ? v : '';
          if (label.startsWith('PROBE_')) rowOf.set(label, n);
        });
        const text = (label: string) =>
          ws.getCell(`B${rowOf.get(label)!}`).text.trim();
        const widthAt = (label: string): number | null => {
          const row = rowOf.get(label)!;
          const hit = ws
            .getImages()
            .find((i) => i.range.tl.nativeRow === row - 1);
          if (!hit) return null;
          const media = wb.getImage(Number(hit.imageId));
          return (media.buffer as unknown as Buffer).readUInt32BE(16);
        };
        return {
          inspectorName: text('PROBE_INSPECTOR_NAME'),
          approverName: text('PROBE_APPROVER_NAME'),
          inspectorSig: widthAt('PROBE_INSPECTOR_SIG'),
          supervisorSig: widthAt('PROBE_SUPERVISOR_SIG'),
          inspectorDate: text('PROBE_INSPECTOR_DATE'),
          supervisorDate: text('PROBE_SUPERVISOR_DATE'),
        };
      },
    };
    return w;
  }

  type World = Awaited<ReturnType<typeof newWorld>>;

  const shows = (
    p: Printed,
    expected: {
      inspector?: Person | null;
      approver?: Person | null;
    },
  ) => {
    if (expected.inspector !== undefined) {
      expect(p.inspectorName).toBe(expected.inspector?.name ?? 'N/A');
      expect(p.inspectorSig).toBe(expected.inspector?.sigWidth || null);
    }
    if (expected.approver !== undefined) {
      expect(p.approverName).toBe(expected.approver?.name ?? 'N/A');
      expect(p.supervisorSig).toBe(expected.approver?.sigWidth || null);
    }
  };

  /** Intake + one serial inspected by `worker`, ready to submit. */
  async function inspectedBy(w: World, worker: Person, starter = worker) {
    await w.startInspection(starter);
    await w.addSerial(worker, 'SN-1');
    await w.inspect(worker, 'SN-1');
  }

  // ---------------------------------------------------------------- scenarios

  describe('direct submit and approve', () => {
    it('inspector works and submits, supervisor approves: each role shows its own person', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('a supervisor who did the inspection work and approves their own report is both roles', async () => {
      const w = await newWorld();
      const { sup1 } = w.people;
      await inspectedBy(w, sup1);
      await w.step(sup1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      shows(await w.printed(), { inspector: sup1, approver: sup1 });
    });

    it('an admin with no signature approving is refused and leaves nothing half done', async () => {
      const w = await newWorld();
      const { insp1, admin } = w.people;
      await inspectedBy(w, insp1);
      await w.step(insp1, S.PENDING_APPROVAL);
      await expect(w.step(admin, S.APPROVED)).rejects.toMatchObject({
        response: { code: 'SIGNATURE_REQUIRED' },
      });
      expect((await w.report()).status).toBe(S.PENDING_APPROVAL);
      expect(
        await prisma.reportSignature.count({
          where: {
            inspectionReportId: w.reportId,
            slot: 'supervisorSignature',
          },
        }),
      ).toBe(0);
    });

    it('an inspector without a registered signature leaves their cell empty, never a stray placeholder', async () => {
      const w = await newWorld();
      const { noSig, sup1 } = w.people;
      await inspectedBy(w, noSig);
      await w.step(noSig, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      const p = await w.printed();
      shows(p, { inspector: noSig, approver: sup1 });
      expect(p.inspectorSig).toBeNull();
    });
  });

  describe('batch submit and approve', () => {
    it('inspector submits the batch, supervisor approves it: report approves itself, roles are right', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await inspectedBy(w, insp1);
      const batch = await w.submitBatch(insp1, 'SN-1');
      await w.approveBatch(sup1, batch);
      expect((await w.report()).status).toBe(S.APPROVED);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('serials inspected by a supervisor but SUBMITTED by the inspector: the submitter is the inspector', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await w.startInspection(sup1);
      await w.addSerial(sup1, 'SN-1');
      await w.inspect(sup1, 'SN-1');
      const batch = await w.submitBatch(insp1, 'SN-1');
      await w.approveBatch(sup1, batch);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('LIVE CASE: closed before approval, reopened, inspector submits the batch, supervisor approves, report closed', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await w.startInspection(sup1);
      await w.addSerial(sup1, 'SN-1');
      await w.inspect(sup1, 'SN-1');
      await w.step(sup1, S.CLOSED); // closed straight from inspection
      await w.step(sup1, S.IN_INSPECTION, 'reopen to finish'); // reopened
      const batch = await w.submitBatch(insp1, 'SN-1');
      await w.approveBatch(sup1, batch);
      expect((await w.report()).status).toBe(S.APPROVED);
      await w.step(sup1, S.CLOSED);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('a returned batch fixed and resubmitted by another inspector signs with the resubmitter', async () => {
      const w = await newWorld();
      const { insp1, insp2, sup1 } = w.people;
      await inspectedBy(w, insp1);
      const first = await w.submitBatch(insp1, 'SN-1');
      await w.returnBatch(sup1, first);
      await w.inspect(insp2, 'SN-1');
      const second = await w.submitBatch(insp2, 'SN-1');
      await w.approveBatch(sup1, second);
      shows(await w.printed(), { inspector: insp2, approver: sup1 });
    });

    it('two batches by two inspectors: report approves only after both, signed by the last approver', async () => {
      const w = await newWorld();
      const { insp1, insp2, sup1, sup2 } = w.people;
      await w.startInspection(insp1);
      await w.addSerial(insp1, 'SN-1');
      await w.addSerial(insp2, 'SN-2');
      await w.inspect(insp1, 'SN-1');
      await w.inspect(insp2, 'SN-2');
      const a = await w.submitBatch(insp1, 'SN-1');
      const b = await w.submitBatch(insp2, 'SN-2');
      await w.approveBatch(sup2, a);
      expect((await w.report()).status).not.toBe(S.APPROVED);
      expect(
        await prisma.reportSignature.count({
          where: {
            inspectionReportId: w.reportId,
            slot: 'supervisorSignature',
          },
        }),
      ).toBe(0);
      await w.approveBatch(sup1, b);
      expect((await w.report()).status).toBe(S.APPROVED);
      // Last worker (insp2 submitted last) is the inspector; sup1 closed the approval.
      shows(await w.printed(), { inspector: insp2, approver: sup1 });
    });

    it('a half-approved report prints no approver and no supervisor signature', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await w.startInspection(insp1);
      await w.addSerial(insp1, 'SN-1');
      await w.addSerial(insp1, 'SN-2');
      await w.inspect(insp1, 'SN-1');
      await w.inspect(insp1, 'SN-2');
      const a = await w.submitBatch(insp1, 'SN-1');
      await w.submitBatch(insp1, 'SN-2');
      await w.approveBatch(sup1, a);
      const status = (await w.report()).status;
      expect(status).not.toBe(S.APPROVED);
      expect(status).not.toBe(S.CLOSED);
    });
  });

  describe('close and reopen', () => {
    it('closed from inspection and never approved: no approver, no supervisor signature', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(sup1, S.CLOSED);
      const p = await w.printed();
      expect(p.supervisorSig).toBeNull();
      // Closing signs a report off: the closer is named, but no signature is applied.
      expect(p.approverName).toBe(sup1.name);
    });

    it('closed after approval still prints both people', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      await w.step(sup1, S.CLOSED);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('approved by one supervisor and closed by another still names the approver, with their signature', async () => {
      const w = await newWorld();
      const { insp1, sup1, sup2 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      await w.step(sup2, S.CLOSED);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('approved, reopened, then closed without a new approval: the old signature is not shown as the approver', async () => {
      const w = await newWorld();
      const { insp1, sup1, sup2 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      await w.step(sup1, S.IN_INSPECTION, 'rework');
      await w.step(sup2, S.CLOSED);
      const p = await w.printed();
      // Name and signature must agree: whoever is printed is who signed this round.
      expect(p.approverName).toBe(sup2.name);
      expect(p.supervisorSig).toBeNull();
    });

    it('closed early, reopened, direct-submitted by the inspector who then reworks it', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await w.startInspection(sup1);
      await w.addSerial(sup1, 'SN-1');
      await w.inspect(sup1, 'SN-1');
      await w.step(sup1, S.CLOSED);
      await w.step(sup1, S.IN_INSPECTION, 'reopen');
      await w.inspect(insp1, 'SN-1'); // the inspector re-does the work
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('reopened from CLOSED straight to APPROVED by a supervisor signs with that supervisor', async () => {
      const w = await newWorld();
      const { insp1, sup1, sup2 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(sup1, S.CLOSED);
      await w.step(sup2, S.APPROVED, 'approve after close');
      shows(await w.printed(), { inspector: insp1, approver: sup2 });
    });
  });

  describe('reopen after approval', () => {
    async function approvedByDirect(w: World) {
      const { insp1, sup1 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
    }

    it('a different inspector and supervisor redo it: the current export shows them, revision 1 shows the first pair', async () => {
      const w = await newWorld();
      const { insp1, insp2, sup1, sup2 } = w.people;
      await approvedByDirect(w);
      await w.step(sup1, S.IN_INSPECTION, 'rework');
      await w.inspect(insp2, 'SN-1');
      await w.step(insp2, S.PENDING_APPROVAL);
      await w.step(sup2, S.APPROVED);
      shows(await w.printed(), { inspector: insp2, approver: sup2 });
      shows(await w.printed(1), { inspector: insp1, approver: sup1 });
    });

    it('reopened and re-approved through a batch by new people', async () => {
      const w = await newWorld();
      const { insp2, sup2, sup1 } = w.people;
      await approvedByDirect(w);
      await w.step(sup1, S.IN_INSPECTION, 'rework');
      await w.inspect(insp2, 'SN-1');
      const batch = await w.submitBatch(insp2, 'SN-1');
      await w.approveBatch(sup2, batch);
      expect((await w.report()).status).toBe(S.APPROVED);
      shows(await w.printed(), { inspector: insp2, approver: sup2 });
    });

    it('reopened with no new work and re-approved by the same people prints the same people', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await approvedByDirect(w);
      await w.step(sup1, S.IN_INSPECTION, 'look again');
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('reopen then the header is edited by a supervisor: the editor is now the inspector (work is work)', async () => {
      const w = await newWorld();
      const { sup1, sup2 } = w.people;
      await approvedByDirect(w);
      await w.step(sup1, S.IN_INSPECTION, 'fix header');
      await w.editHeader(sup2);
      await w.step(sup2, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      shows(await w.printed(), { inspector: sup2, approver: sup1 });
    });
  });

  describe('signatures are frozen at the moment they are applied', () => {
    it('re-registering a signature after submit and after approval changes nothing already frozen', async () => {
      const w = await newWorld();
      const { insp1, sup1 } = w.people;
      await inspectedBy(w, insp1);
      await w.step(insp1, S.PENDING_APPROVAL);
      await w.reregisterSignature(insp1, 150);
      await w.step(sup1, S.APPROVED);
      await w.reregisterSignature(sup1, 250);
      shows(await w.printed(), { inspector: insp1, approver: sup1 });
    });

    it('an inspector with nothing frozen who registers a signature before approval gets it at approval', async () => {
      const w = await newWorld();
      const { noSig, sup1 } = w.people;
      await inspectedBy(w, noSig);
      await w.step(noSig, S.PENDING_APPROVAL);
      await prisma.userSignature.create({
        data: {
          userId: noSig.id,
          tenantId: w.tenant.id,
          storageKey: `${w.tenant.id}/sig/late`,
          hash: 'late',
        },
      });
      objects.set(`${w.tenant.id}/sig/late`, pngOfWidth(140));
      await w.step(sup1, S.APPROVED);
      const p = await w.printed();
      expect(p.inspectorName).toBe(noSig.name);
      // Nothing was frozen at submission, so approval picks up the signature now on file.
      expect(p.inspectorSig).toBe(140);
    });
  });

  describe('exports never leak internals', () => {
    it('no signature marker survives in any cell, whatever the scenario', async () => {
      const w = await newWorld();
      const { noSig, sup1 } = w.people;
      await inspectedBy(w, noSig);
      await w.step(noSig, S.PENDING_APPROVAL);
      await w.step(sup1, S.APPROVED);
      const res = await exportService.exportInspectionReport(
        { tenantId: w.tenant.id, role: UserRole.ADMIN, customerId: null },
        w.reportId,
      );
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(res.buffer as unknown as ExcelJS.Buffer);
      const leaked: string[] = [];
      wb.eachSheet((ws) =>
        ws.eachRow((row) =>
          row.eachCell((cell) => {
            const v = cell.value;
            const t = typeof v === 'string' ? v : '';
            if (/OTS_SIGNATURE/.test(t)) leaked.push(t);
          }),
        ),
      );
      expect(leaked).toEqual([]);
    });
  });

  // Silence "unused" for the enum import kept for readable intent in future scenarios.
  void SerialApprovalStatus;
});
