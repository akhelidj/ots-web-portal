import { approveAllPipes } from '../workflow/__testing__/approve-all-pipes';
/**
 * Integration test: who can download a report, and what an optional customer signature
 * prints.
 *
 * Real ExportService (real template workbook) + workflow + signatures services against the
 * test Postgres.
 */
import { ForbiddenException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { InspectionReportStatus as S, UserRole } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { ExportService } from './export.service';
import { RevisionService } from '../revision/revision.service';
import { InspectionReportWorkflowService } from '../workflow/inspection-report-workflow.service';
import { InspectionReportsService } from '../inspection-reports/inspection-reports.service';
import { SignaturesService } from '../signatures/signatures.service';
import { AttachmentStorage } from '../storage/attachment-storage.types';
import { LocalAttachmentStorage } from '../storage/local-attachment.storage';
import {
  seedTenant,
  seedCustomer,
  seedRealDrillPipeTemplate,
  seedApprovableSerial,
  resetInspectionDomain,
  makeFilesServiceStub,
  seedChildReport,
  seedTemplateWorkbook,
} from '../../../test/seed-helpers';

function makePng(): Buffer {
  const ihdr = Buffer.alloc(8 + 13 + 4);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(600, 8);
  ihdr.writeUInt32BE(200, 12);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    ihdr,
    Buffer.from([
      0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]),
  ]);
}

/**
 * The real local storage (the export reads the template workbook through it), with the
 * signature objects redirected to memory so the test leaves nothing on disk.
 */
function memoryStorage(): AttachmentStorage {
  const objects = new Map<string, Buffer>();
  return Object.assign(Object.create(new LocalAttachmentStorage()), {
    buildSignatureKey: (ref: {
      tenantId: string;
      userId: string;
      objectId: string;
    }) => `${ref.tenantId}/signatures/${ref.userId}/${ref.objectId}`,
    putSignature: (key: string, buf: Buffer) => {
      objects.set(key, buf);
      return Promise.resolve();
    },
    getSignature: (key: string) => Promise.resolve(objects.get(key) ?? null),
    deleteSignature: (key: string) => {
      objects.delete(key);
      return Promise.resolve();
    },
  }) as AttachmentStorage;
}

const REAL_DRILL_PIPE_TEMPLATE_PATH = resolve(
  __dirname,
  '../../../scripts/valid-template.xlsx',
);

/** Runs the shipped data migration (the same SQL `prisma migrate deploy` applies). */
const SUPERVISOR_ROLE_MIGRATION_SQL = readFileSync(
  resolve(
    __dirname,
    '../../../prisma/migrations/20261014120000_supervisor_signature_role/migration.sql',
  ),
  'utf8',
);
describe('export access and customer signature [integration]', () => {
  let prisma: PrismaService;
  let exportService: ExportService;
  let workflow: InspectionReportWorkflowService;
  let reports: InspectionReportsService;
  let signatures: SignaturesService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    const storage = memoryStorage();
    const revisionService = new RevisionService();
    exportService = new ExportService(prisma, storage);
    workflow = new InspectionReportWorkflowService(prisma, revisionService);
    reports = new InspectionReportsService(
      prisma,
      makeFilesServiceStub(),
      new RevisionService(),
    );
    signatures = new SignaturesService(prisma, storage);
  });

  const clearAll = async () => {
    await resetInspectionDomain(prisma);
  };

  afterAll(async () => {
    await clearAll();
    await prisma?.onModuleDestroy();
  });

  beforeEach(clearAll);

  const runSupervisorRoleMigration = () =>
    prisma.$executeRawUnsafe(SUPERVISOR_ROLE_MIGRATION_SQL);

  /**
   * A report in inspection with one serial. Its template workbook carries extra cells for a
   * customer signature, the customer's name and sign date, and the inspector's signature.
   */
  async function inInspection() {
    const tenant = await seedTenant(prisma);
    const customer = await seedCustomer(prisma, tenant.id);
    const template = await seedRealDrillPipeTemplate(prisma, tenant.id);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      readFileSync(REAL_DRILL_PIPE_TEMPLATE_PATH) as unknown as Parameters<
        typeof workbook.xlsx.load
      >[0],
    );
    const extra = workbook.addWorksheet('Sign-off');
    ['custSig', 'custName', 'custDate', 'inspSigX'].forEach((token, i) => {
      extra.getCell(i + 1, 1).value = `{{${token}}}`;
    });
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
    const hash = createHash('sha256').update(bytes).digest('hex');
    const fileKey = await seedTemplateWorkbook(
      tenant.id,
      'DRILL_PIPE_REPORT',
      bytes,
    );
    const def = template.definitionJson as unknown as {
      fields: unknown[];
      export: { global: unknown[] };
    };
    await prisma.template.update({
      where: { id: template.id },
      data: {
        fileKey,
        hash,
        definitionJson: {
          ...def,
          fields: [
            ...def.fields,
            {
              key: 'custSig',
              label: 'Customer approval',
              type: 'signature',
              scope: 'header',
              // An older definition stored it as required: it is optional all the same.
              required: true,
              signer: 'CUSTOMER',
              signerNameToken: '{{custName}}',
              signDateToken: '{{custDate}}',
            },
          ],
          export: {
            ...def.export,
            global: [
              ...def.export.global,
              { token: '{{custSig}}', signature: 'field:custSig' },
              { token: '{{custName}}', signerName: 'field:custSig' },
              { token: '{{custDate}}', signDate: 'field:custSig' },
              { token: '{{inspSigX}}', computed: 'inspectorSignature' },
            ],
          },
        } as never,
      },
    });

    const person = (role: UserRole, name: string, customerId?: string) =>
      prisma.user.create({
        data: {
          tenantId: tenant.id,
          email: `${role.toLowerCase()}-${Date.now()}-${Math.random()}@example.test`,
          name,
          role,
          passwordHash: 'x',
          customerId,
        },
      });
    const inspector = await person(UserRole.INSPECTOR, 'Ivy Inspector');
    const supervisor = await person(UserRole.SUPERVISOR, 'Sally Supervisor');
    const client = await person(UserRole.CUSTOMER, 'Carl Client', customer.id);
    await signatures.saveForUser(
      { id: inspector.id, tenantId: tenant.id },
      makePng(),
    );

    const created = await reports.createReport(tenant.id, 'user-admin', {
      customerId: customer.id,
      poNumber: 'PO-SIGX',
      templateKey: 'DRILL_PIPE_REPORT',
    });
    const admin = {
      id: 'user-admin',
      tenantId: tenant.id,
      role: UserRole.ADMIN,
    };
    let r = await workflow.transition(
      admin,
      created.id,
      S.RECEIVED,
      created.version,
    );
    for (const to of [S.READY_FOR_CLEANING, S.READY_FOR_INSPECTION]) {
      r = await workflow.transition(admin, created.id, to, r.version);
    }
    // The inspector starts it, so theirs is the signature frozen at submission.
    await workflow.transition(
      { id: inspector.id, tenantId: tenant.id, role: UserRole.INSPECTOR },
      created.id,
      S.IN_INSPECTION,
      r.version,
    );
    await seedApprovableSerial(prisma, tenant.id, created.id, 'SN-001');

    const actor = (u: { id: string; role: UserRole }) => ({
      id: u.id,
      tenantId: tenant.id,
      role: u.role,
    });
    const approve = async () => {
      const current = await prisma.inspectionReport.findUniqueOrThrow({
        where: { id: created.id },
      });
      const pending = await workflow.transition(
        actor(inspector),
        created.id,
        S.PENDING_APPROVAL,
        current.version,
      );
      await approveAllPipes(prisma, created.id);
      await workflow.transition(
        actor(supervisor),
        created.id,
        S.APPROVED,
        pending.version,
      );
    };
    const sign = () =>
      signatures.signCustomerField(
        {
          id: client.id,
          tenantId: tenant.id,
          role: client.role,
          customerId: client.customerId,
        },
        created.id,
        'custSig',
        makePng(),
      );
    const asStaff = { tenantId: tenant.id, role: UserRole.RECEIVER };
    const asCustomer = {
      tenantId: tenant.id,
      role: UserRole.CUSTOMER,
      customerId: customer.id,
    };
    return {
      tenant,
      reportId: created.id,
      admin,
      client,
      approve,
      sign,
      asStaff,
      asCustomer,
    };
  }

  /** Every cell's text, and how many pictures the workbook holds. */
  async function read(buffer: Buffer) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(
      buffer as unknown as Parameters<typeof workbook.xlsx.load>[0],
    );
    const cells: string[] = [];
    let pictures = 0;
    workbook.eachSheet((sheet) => {
      pictures += sheet.getImages().length;
      sheet.eachRow((row) =>
        row.eachCell((cell) => cells.push(JSON.stringify(cell.value ?? ''))),
      );
    });
    return { text: cells.join('|'), pictures };
  }

  it('lets staff download an unfinished report, marked as a draft', async () => {
    const { reportId, asStaff } = await inInspection();
    const res = await exportService.exportInspectionReport(asStaff, reportId);
    expect(res.filename).toMatch(/_DRAFT\.xlsx$/);
    const { text } = await read(res.buffer);
    expect(text).toContain('SN-001');
    expect(text).not.toContain('{{');
  });

  it('lets staff download a report that has no serials yet', async () => {
    const { tenant, asStaff, asCustomer } = await inInspection();
    const empty = await reports.createReport(tenant.id, 'user-admin', {
      customerId: asCustomer.customerId,
      poNumber: 'PO-EMPTY',
      templateKey: 'DRILL_PIPE_REPORT',
    });
    const res = await exportService.exportInspectionReport(asStaff, empty.id);
    expect(res.filename).toMatch(/_DRAFT\.xlsx$/);
    const { text } = await read(res.buffer);
    expect(text).toContain('PO-EMPTY');
    expect(text).not.toContain('{{');
  });

  it('refuses a customer until the report is approved', async () => {
    const { reportId, asCustomer } = await inInspection();
    await expect(
      exportService.exportInspectionReport(asCustomer, reportId),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('exports an unsigned approved report with the signature cells empty', async () => {
    const { reportId, asCustomer, approve } = await inInspection();
    await approve();
    const res = await exportService.exportInspectionReport(
      asCustomer,
      reportId,
    );
    expect(res.filename).not.toContain('DRAFT');
    const { text } = await read(res.buffer);
    expect(text).toContain('Sally Supervisor');
    expect(text).not.toContain('Carl Client');
    expect(text).not.toContain('{{');
  });

  it('prints the signature, name and date once the customer signs, and keeps the name', async () => {
    const { reportId, asCustomer, client, approve, sign } =
      await inInspection();
    await approve();
    const before = await read(
      (await exportService.exportInspectionReport(asCustomer, reportId)).buffer,
    );
    await sign();
    await prisma.user.update({
      where: { id: client.id },
      data: { name: 'Renamed Later' },
    });

    const after = await read(
      (await exportService.exportInspectionReport(asCustomer, reportId)).buffer,
    );
    expect(after.pictures).toBe(before.pictures + 1);
    expect(after.text).toContain('Carl Client');
    expect(after.text).not.toContain('Renamed Later');
    const signed = await prisma.reportSignature.findFirstOrThrow({
      where: { inspectionReportId: reportId, slot: 'field:custSig' },
    });
    expect(after.text).toContain(signed.signedAt.toLocaleDateString());
  });

  it('shows no earlier sign-off on a reopened report, and clears the customer signature', async () => {
    const { reportId, asStaff, admin, approve, sign } = await inInspection();
    await approve();
    await sign();
    const approved = await read(
      (await exportService.exportInspectionReport(asStaff, reportId)).buffer,
    );

    const current = await prisma.inspectionReport.findUniqueOrThrow({
      where: { id: reportId },
    });
    await workflow.transition(
      admin,
      reportId,
      S.IN_INSPECTION,
      current.version,
      'Correction needed',
    );

    const res = await exportService.exportInspectionReport(asStaff, reportId);
    expect(res.filename).toContain('_DRAFT');
    const draft = await read(res.buffer);
    expect(draft.text).not.toContain('Sally Supervisor');
    expect(draft.text).not.toContain('Carl Client');
    // The inspector's and the customer's pictures are both gone.
    expect(draft.pictures).toBe(approved.pictures - 2);

    // The revision that was signed still prints its signature.
    const old = await read(
      (await exportService.exportInspectionReport(asStaff, reportId, 1)).buffer,
    );
    expect(old.text).toContain('Carl Client');
  });

  it('adds an unfinished rework to a staff download only, as a draft without sign-off', async () => {
    const { tenant, reportId, asStaff, asCustomer, approve } =
      await inInspection();
    await approve();
    const serial = await prisma.serialNumber.findFirstOrThrow({
      where: { inspectionReportId: reportId },
    });
    const child = await seedChildReport(prisma, tenant.id, reportId, {
      status: 'IN_INSPECTION',
    });
    await prisma.childReportSerialNumber.create({
      data: {
        childReportId: child.id,
        serialNumberId: serial.id,
        inspectionData: {},
      },
    });

    const staff = await exportService.exportInspectionReport(asStaff, reportId);
    expect(staff.filename).toMatch(/_DRAFT\.zip$/);
    const zip = await JSZip.loadAsync(staff.buffer);
    const names = Object.keys(zip.files);
    expect(names).toHaveLength(2);
    const draftName = names.find((n) => n.includes('_DRAFT')) as string;
    const childSheet = await read(
      await zip.files[draftName].async('nodebuffer'),
    );
    expect(childSheet.text).not.toContain('Sally Supervisor');

    const theirs = await exportService.exportInspectionReport(
      asCustomer,
      reportId,
    );
    expect(theirs.filename).toMatch(/\.xlsx$/);
    expect(theirs.filename).not.toContain('DRAFT');
  });

  const exporter = (tenantId: string) => ({
    tenantId,
    role: UserRole.ADMIN,
    customerId: null,
  });

  describe('supervisor signature', () => {
    /** APPROVED by a real supervisor who had NO account signature; optional SUPERVISOR field. */
    async function approvedByUnsignedSupervisor() {
      const tenant = await seedTenant(prisma);
      const customer = await seedCustomer(prisma, tenant.id);
      const template = await seedRealDrillPipeTemplate(prisma, tenant.id);
      const created = await reports.createReport(tenant.id, 'user-admin', {
        customerId: customer.id,
        poNumber: 'PO-SUP',
        templateKey: 'DRILL_PIPE_REPORT',
      });
      const admin = {
        id: 'user-admin',
        tenantId: tenant.id,
        role: UserRole.ADMIN,
      };
      const supervisor = await prisma.user.create({
        data: {
          tenantId: tenant.id,
          email: `sup-${Date.now()}@example.test`,
          role: UserRole.SUPERVISOR,
          passwordHash: 'x',
        },
      });

      let r = await workflow.transition(
        admin,
        created.id,
        S.RECEIVED,
        created.version,
      );
      r = await workflow.transition(
        admin,
        created.id,
        S.READY_FOR_CLEANING,
        r.version,
      );
      r = await workflow.transition(
        admin,
        created.id,
        S.READY_FOR_INSPECTION,
        r.version,
      );
      r = await workflow.transition(
        admin,
        created.id,
        S.IN_INSPECTION,
        r.version,
      );
      await seedApprovableSerial(prisma, tenant.id, created.id, 'SN-001');
      const pending = await workflow.transition(
        admin,
        created.id,
        S.PENDING_APPROVAL,
        r.version,
      );
      await approveAllPipes(prisma, created.id);
      await workflow.transition(
        { id: supervisor.id, tenantId: tenant.id, role: UserRole.SUPERVISOR },
        created.id,
        S.APPROVED,
        pending.version,
      );

      const def = template.definitionJson as unknown as {
        fields: unknown[];
        export?: { global?: unknown[] };
      };
      await prisma.template.update({
        where: { id: template.id },
        data: {
          definitionJson: {
            ...def,
            fields: [
              ...def.fields,
              {
                key: 'supSig',
                label: 'Supervisor',
                type: 'signature',
                scope: 'header',
                required: false,
                signer: 'SUPERVISOR',
              },
            ],
            export: {
              ...def.export,
              global: [
                ...(def.export?.global ?? []),
                { token: '{{supSig}}', signature: 'field:supSig' },
              ],
            },
          } as never,
        },
      });
      return { tenant, reportId: created.id, supervisor };
    }

    it('adopts the approver signature when they registered it after approving, and keeps it', async () => {
      const { tenant, reportId, supervisor } =
        await approvedByUnsignedSupervisor();

      // No signature yet: exports fine, nothing frozen.
      await exportService.exportInspectionReport(exporter(tenant.id), reportId);
      expect(
        await prisma.reportSignature.count({
          where: { inspectionReportId: reportId, slot: 'field:supSig' },
        }),
      ).toBe(0);

      await signatures.saveForUser(
        { id: supervisor.id, tenantId: tenant.id },
        makePng(),
      );
      const res = await exportService.exportInspectionReport(
        exporter(tenant.id),
        reportId,
      );
      const zip = await JSZip.loadAsync(res.buffer);
      expect(
        Object.keys(zip.files).some((n) => n.startsWith('xl/media/')),
      ).toBe(true);

      const frozen = await prisma.reportSignature.findFirstOrThrow({
        where: { inspectionReportId: reportId, slot: 'field:supSig' },
      });
      expect(frozen.signedById).toBe(supervisor.id);

      // A later replacement does not change what this revision exports.
      await signatures.saveForUser(
        { id: supervisor.id, tenantId: tenant.id },
        makePng(),
      );
      await exportService.exportInspectionReport(exporter(tenant.id), reportId);
      expect(
        await prisma.reportSignature.count({
          where: { inspectionReportId: reportId, slot: 'field:supSig' },
        }),
      ).toBe(1);
    });

    it('migrating the legacy field to the supervisorSignature role keeps past exports intact', async () => {
      const { tenant, reportId, supervisor } =
        await approvedByUnsignedSupervisor();
      await signatures.saveForUser(
        { id: supervisor.id, tenantId: tenant.id },
        makePng(),
      );
      await exportService.exportInspectionReport(exporter(tenant.id), reportId);
      const legacy = await prisma.reportSignature.findFirstOrThrow({
        where: { inspectionReportId: reportId, slot: 'field:supSig' },
      });

      await runSupervisorRoleMigration();

      // Definition: the field is now the system role; history captured.
      const tpl = await prisma.template.findFirstOrThrow({
        where: { tenantId: tenant.id },
        include: { definitionRevisions: true },
      });
      const def = tpl.definitionJson as unknown as {
        fields: { key: string; role?: string; signer?: string }[];
        export: {
          global: { token: string; computed?: string; signature?: string }[];
        };
      };
      expect(def.fields.find((f) => f.key === 'supSig')).toMatchObject({
        role: 'supervisorSignature',
      });
      expect(
        def.fields.find((f) => f.key === 'supSig')?.signer,
      ).toBeUndefined();
      expect(def.export.global).toContainEqual({
        token: '{{supSig}}',
        computed: 'supervisorSignature',
      });
      expect(tpl.definitionRevisions.length).toBeGreaterThanOrEqual(1);

      // Signature: copied to the role slot, original kept.
      const copied = await prisma.reportSignature.findFirstOrThrow({
        where: { inspectionReportId: reportId, slot: 'supervisorSignature' },
      });
      expect(copied.storageKey).toBe(legacy.storageKey);
      expect(copied.revisionNumber).toBe(legacy.revisionNumber);
      expect(
        await prisma.reportSignature.count({
          where: { inspectionReportId: reportId, slot: 'field:supSig' },
        }),
      ).toBe(1);

      // The export still carries the picture.
      const res = await exportService.exportInspectionReport(
        exporter(tenant.id),
        reportId,
      );
      const zip = await JSZip.loadAsync(res.buffer);
      expect(
        Object.keys(zip.files).some((n) => n.startsWith('xl/media/')),
      ).toBe(true);

      // Idempotent.
      await runSupervisorRoleMigration();
      const again = await prisma.template.findFirstOrThrow({
        where: { tenantId: tenant.id },
        include: { definitionRevisions: true },
      });
      expect(again.definitionRevisions).toHaveLength(
        tpl.definitionRevisions.length,
      );
      expect(
        await prisma.reportSignature.count({
          where: { inspectionReportId: reportId, slot: 'supervisorSignature' },
        }),
      ).toBe(1);
    });

    /** A bare template row (no reports) carrying `definitionJson`, to exercise the shapes. */
    async function templateWith(definitionJson: unknown) {
      const tenant = await seedTenant(prisma);
      const admin = await prisma.user.create({
        data: {
          tenantId: tenant.id,
          email: `mig-${Date.now()}-${Math.random()}@example.test`,
          role: UserRole.ADMIN,
          passwordHash: 'x',
        },
      });
      return prisma.template.create({
        data: {
          tenantId: tenant.id,
          templateKey: 'MIG_TEST',
          templateVersion: 1,
          status: 'ACTIVE',
          fileKey: 'k',
          hash: 'h',
          changeNote: 'n',
          createdById: admin.id,
          definitionJson: definitionJson as never,
        },
      });
    }
    const roleOf = (def: { fields: { key: string; role?: string }[] }) =>
      def.fields.filter((f) => f.role === 'supervisorSignature');

    it('migration: extra legacy fields are re-pointed at the role picture and dropped', async () => {
      const t = await templateWith({
        fields: [
          {
            key: 'a',
            type: 'signature',
            signer: 'SUPERVISOR',
            scope: 'header',
            label: 'A',
          },
          {
            key: 'b',
            type: 'signature',
            signer: 'SUPERVISOR',
            scope: 'header',
            label: 'B',
          },
          {
            key: 'c',
            type: 'signature',
            signer: 'CUSTOMER',
            scope: 'header',
            required: true,
          },
        ],
        export: {
          global: [
            { token: '{{a}}', signature: 'field:a' },
            { token: '{{b}}', signature: 'field:b' },
            { token: '{{c}}', signature: 'field:c' },
          ],
          regions: {},
        },
      });
      await runSupervisorRoleMigration();
      const def = (
        await prisma.template.findUniqueOrThrow({ where: { id: t.id } })
      ).definitionJson as unknown as {
        fields: { key: string; role?: string; signer?: string; type: string }[];
        export: { global: Record<string, string>[] };
      };
      expect(def.fields.map((f) => f.key)).toEqual(['a', 'c']);
      expect(def.fields[0]).toMatchObject({
        type: 'text',
        role: 'supervisorSignature',
      });
      expect(def.fields[0].signer).toBeUndefined();
      expect(def.fields[1]).toMatchObject({
        type: 'signature',
        signer: 'CUSTOMER',
      });
      expect(def.export.global).toEqual([
        { token: '{{a}}', computed: 'supervisorSignature' },
        { token: '{{b}}', signature: 'supervisorSignature' },
        { token: '{{c}}', signature: 'field:c' },
      ]);
      expect(roleOf(def)).toHaveLength(1);
    });

    it('migration: when the role is already bound, only the legacy field is re-pointed', async () => {
      const t = await templateWith({
        fields: [
          {
            key: 'sup',
            type: 'text',
            role: 'supervisorSignature',
            scope: 'header',
          },
          {
            key: 'a',
            type: 'signature',
            signer: 'SUPERVISOR',
            scope: 'header',
          },
        ],
        export: {
          global: [
            { token: '{{sup}}', computed: 'supervisorSignature' },
            { token: '{{a}}', signature: 'field:a' },
          ],
          regions: {},
        },
      });
      await runSupervisorRoleMigration();
      const def = (
        await prisma.template.findUniqueOrThrow({ where: { id: t.id } })
      ).definitionJson as unknown as {
        fields: { key: string; role?: string }[];
        export: { global: Record<string, string>[] };
      };
      expect(def.fields.map((f) => f.key)).toEqual(['sup']);
      expect(def.export.global).toEqual([
        { token: '{{sup}}', computed: 'supervisorSignature' },
        { token: '{{a}}', signature: 'supervisorSignature' },
      ]);
    });
  });
});
