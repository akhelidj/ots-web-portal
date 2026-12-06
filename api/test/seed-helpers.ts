/**
 * Shared seed helpers for API integration specs (run against the ots_test DB).
 *
 * Factored out of the create-path spec so the create-path, workflow, and upcoming
 * revision-engine specs all agree on valid Tenant/Customer/Template row shapes
 * (e.g. Template requires fileKey/hash/changeNote/createdById). Per-spec table
 * RESET is intentionally kept inline in each spec, since which tables a spec must
 * clear differs by spec — only the seeding is shared here.
 */
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import {
  InspectionReportStatus,
  TemplateApprovalStatus,
  SerialApprovalStatus,
  ChildReportStatus,
  ChildReportType,
  SerialDisposition,
} from '@prisma/client';
import { PrismaService } from '../src/app/prisma/prisma.service';
import type { FilesService } from '../src/app/files/files.service';
import { LocalAttachmentStorage } from '../src/app/storage/local-attachment.storage';

/**
 * The workbook bytes now live in the storage abstraction, not in Postgres. Specs
 * run with the default STORAGE_DRIVER=local (no env), so seeders write through the
 * real local backend under api/uploads/templates/<key> — byte-identical to what the
 * app reads back on export / token / definition paths.
 */
const seedStorage = new LocalAttachmentStorage();

/**
 * Persist a template workbook to storage under the canonical key and return that
 * key for the row's `fileKey`. Every template seeder funnels through this so the
 * storage-backed read paths find the bytes.
 */
export async function seedTemplateWorkbook(
  tenantId: string,
  templateKey: string,
  bytes: Buffer,
  version = 1,
): Promise<string> {
  const fileKey = seedStorage.buildTemplateKey({
    tenantId,
    templateKey,
    version,
  });
  await seedStorage.putTemplate(fileKey, bytes);
  return fileKey;
}

/**
 * A stand-in FilesService for specs that construct a service which now takes
 * FilesService as a constructor dep but never exercises an attachment path.
 * Every reachable method throws loudly, so if a future change routes a *tested*
 * path through file storage it fails with a clear message instead of a silent
 * `undefined is not a function`. Only the methods the attachment path could reach
 * are stubbed — keep this in sync with FilesService's public surface.
 */
export function makeFilesServiceStub(): FilesService {
  const notWired = (method: string) => (): never => {
    throw new Error(
      `FilesService.${method} was called by a spec that wired a stub — ` +
        `this path was not expected to touch attachment storage.`,
    );
  };
  return {
    saveAttachmentBinary: notWired('saveAttachmentBinary'),
    removeAttachmentBinary: notWired('removeAttachmentBinary'),
    buildAttachmentUrl: notWired('buildAttachmentUrl'),
    resolveAttachmentForDownload: notWired('resolveAttachmentForDownload'),
  } as unknown as FilesService;
}

/**
 * Truncate the whole inspection domain in FK-safe (child → parent) order.
 *
 * All integration specs share ONE test database (maxWorkers: 1), so each spec must
 * fully clear the domain in beforeEach — otherwise a prior suite's rows (serials,
 * transition logs, revisions, …) FK-block a later suite's inspectionReport delete.
 * Centralised here so every spec agrees on the order and no spec has to enumerate
 * the child tables it happens not to seed.
 */
export async function resetInspectionDomain(prisma: PrismaService) {
  await prisma.inspectionApprovalBatchSerialNumber.deleteMany();
  await prisma.inspectionApprovalBatch.deleteMany();
  await prisma.childReportSerialNumber.deleteMany();
  await prisma.fieldImage.deleteMany();
  await prisma.attachment.deleteMany();
  await prisma.childReportRevision.deleteMany();
  await prisma.childReportTransitionLog.deleteMany();
  await prisma.childReport.deleteMany();
  await prisma.serialNumber.deleteMany();
  await prisma.inspectionReportRevision.deleteMany();
  await prisma.inspectionReportTransitionLog.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.reportSignature.deleteMany();
  await prisma.inspectionReport.deleteMany();
  await prisma.templateDefinitionRevision.deleteMany();
  await prisma.template.deleteMany();
  await prisma.tool.deleteMany();
  await prisma.toolCategory.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.userSignature.deleteMany();
  await prisma.user.deleteMany();
  await prisma.tenant.deleteMany();
}

export function seedTenant(prisma: PrismaService, name = 'F2 test tenant') {
  return prisma.tenant.create({ data: { name } });
}

export function seedCustomer(prisma: PrismaService, tenantId: string) {
  return prisma.customer.create({
    data: { tenantId, name: 'Acme Drilling', code: 'ACME' },
  });
}

/**
 * The committed drill-pipe definition (the SAME artifact the backfill writes and the
 * engine gate/export/form consumers read). Loaded once from disk so seeders can attach
 * it by default — post-cutover every DRILL_PIPE_REPORT template carries it, so the
 * default gate-crossing fixture must too. `as unknown` — callers write it to a Json column.
 */
const DRILL_PIPE_DEFINITION: unknown = JSON.parse(
  readFileSync(
    resolve(
      __dirname,
      '../src/app/template/definitions/drill-pipe-v1.definition.json',
    ),
    'utf-8',
  ),
);

/**
 * Resolve the definitionJson to seed onto a template. When `opts.definitionJson` is
 * omitted, the default depends on the key: DRILL_PIPE_REPORT gets the real committed
 * definition (matching production post-cutover); any other key stays NULL (a non-drill-
 * pipe template has no drill-pipe definition). Passing `{ definitionJson: null }` forces
 * NULL explicitly — for the deliberate-NULL specs that test the missing-definition path.
 */
function resolveSeedDefinition(
  templateKey: string,
  opts?: { definitionJson?: unknown | null },
): unknown | undefined {
  if (opts && 'definitionJson' in opts) {
    // Explicit choice (including null) wins. `null` → column stays NULL.
    return opts.definitionJson ?? undefined;
  }
  return templateKey === 'DRILL_PIPE_REPORT'
    ? DRILL_PIPE_DEFINITION
    : undefined;
}

/**
 * Seed an ACTIVE template. `approvalStatus` defaults to APPROVED — the same column
 * default production uses — so every spec that predates the admin validation gate keeps
 * seeding a *usable* template. Pass PENDING_APPROVAL / REJECTED to seed an unusable one
 * for the consumption-gate specs.
 */
export async function seedActiveTemplate(
  prisma: PrismaService,
  tenantId: string,
  templateKey: string,
  opts?: {
    definitionJson?: unknown | null;
    approvalStatus?: TemplateApprovalStatus;
  },
) {
  const fileKey = await seedTemplateWorkbook(
    tenantId,
    templateKey,
    Buffer.from(`template-blob-${templateKey}`),
  );
  return prisma.template.create({
    data: {
      tenantId,
      templateKey,
      templateVersion: 1,
      status: 'ACTIVE',
      fileKey,
      hash: `hash-${templateKey}`,
      changeNote: 'seed',
      createdById: 'seed-user',
      approvalStatus: opts?.approvalStatus ?? TemplateApprovalStatus.APPROVED,
      definitionJson: resolveSeedDefinition(templateKey, opts) as never,
    },
  });
}

/**
 * Seed a bare InspectionReport in a chosen status. The template fields are plain
 * columns (no FK to Template — only the nullable legacyTemplateVersion is a FK), so
 * a report row stands alone without seeding a Template. Used by specs that need a
 * report parked in a specific status (e.g. the serial-numbers edit-guard matrix,
 * which reads inspectionReport.status). Defaults to DRAFT.
 */
export function seedInspectionReport(
  prisma: PrismaService,
  tenantId: string,
  opts: {
    status?: InspectionReportStatus;
    customerId?: string;
    poNumber?: string;
  } = {},
) {
  return prisma.inspectionReport.create({
    data: {
      tenantId,
      customerId: opts.customerId,
      poNumber: opts.poNumber ?? 'PO-SEED',
      templateKey: 'DRILL_PIPE_REPORT',
      templateVersion: 1,
      templateHash: 'hash-DRILL_PIPE_REPORT',
      status: opts.status ?? InspectionReportStatus.DRAFT,
    },
  });
}

/**
 * Seed a Template whose workbook is the REAL tracked DRILL_PIPE_REPORT xlsx
 * (api/scripts/valid-template.xlsx) rather than the dummy buffer seedActiveTemplate
 * writes. Export/token/definition need a genuine OOXML template — ExcelJS throws on
 * the dummy blob — so this variant writes the real bytes through storage. Other
 * specs keep using seedActiveTemplate (they never load the workbook).
 *
 * The hash DEFAULTS to the real sha256 of the workbook bytes — production's
 * invariant (createTemplate sets hash = sha256(workbook)). createReport copies
 * template.hash onto the report, and export both re-verifies
 * report.templateHash === template.hash AND re-hashes the fetched storage bytes
 * against template.hash, so seeding the true sha256 makes every export check pass.
 * `opts.hash` overrides it for a deliberate-mismatch spec.
 */
const REAL_DRILL_PIPE_TEMPLATE_PATH = resolve(
  __dirname,
  '../scripts/valid-template.xlsx',
);

export async function seedRealDrillPipeTemplate(
  prisma: PrismaService,
  tenantId: string,
  opts?: { definitionJson?: unknown | null; hash?: string },
) {
  const bytes = readFileSync(REAL_DRILL_PIPE_TEMPLATE_PATH);
  const fileKey = await seedTemplateWorkbook(
    tenantId,
    'DRILL_PIPE_REPORT',
    bytes,
  );
  return prisma.template.create({
    data: {
      tenantId,
      templateKey: 'DRILL_PIPE_REPORT',
      templateVersion: 1,
      status: 'ACTIVE',
      fileKey,
      hash: opts?.hash ?? createHash('sha256').update(bytes).digest('hex'),
      changeNote: 'seed-real-xlsx',
      createdById: 'seed-user',
      definitionJson: resolveSeedDefinition('DRILL_PIPE_REPORT', opts) as never,
    },
  });
}

/**
 * Mirror of DRILL_PIPE_REQUIRED_KEYS in
 * api/src/app/workflow/inspection-report-workflow.service.ts (that const is not
 * exported). These are the inspectionData keys the IN_INSPECTION → PENDING_APPROVAL
 * gate requires present (non-null / non-empty) for a DRILL_PIPE_REPORT serial.
 * Kept deliberately in sync: if the service's required-key list changes, this must
 * follow, or the approval gate can no longer be crossed by seedApprovableSerial.
 */
const DRILL_PIPE_REQUIRED_KEYS = [
  'box.minTongSpace',
  'box.minOD',
  'box.minBoxThreads',
  'box.minEccShoulder',
  'box.maxCounterBoreDiameter',
  'box.maxCounterBoreLength',
  'box.bevelDiameterMin',
  'box.bevelDiameterMax',
  'box.condition',
  'pin.minTongSpace',
  'pin.minOD',
  'pin.maxID',
  'pin.minEccShoulder',
  'pin.lengthPinConnMin',
  'pin.lengthPinConnMax',
  'pin.maxLengthPinBase',
  'pin.bevelDiameterMin',
  'pin.bevelDiameterMax',
  'pin.condition',
  'box.hardBanding',
  'body.wallRemaining',
  'body.odDecrease',
  'body.emiResult',
  'body.slipArea',
  'body.corrosionIn',
  'body.corrosionOut',
  'body.ipc',
  'body.bentJoints',
  'final.isNew',
  'final.isPremium',
  'final.isC2',
  'final.isScrap',
];

/**
 * Seed one SerialNumber whose inspectionData satisfies the PENDING_APPROVAL gate
 * for a DRILL_PIPE_REPORT: every required key populated with a non-empty value,
 * plus a disposition at the declared source inspectionData.body.emiResult (NOT the
 * SerialDisposition column). This is exactly what lets a report cross
 * IN_INSPECTION → PENDING_APPROVAL so the approval snapshot can be exercised.
 */
export function seedApprovableSerial(
  prisma: PrismaService,
  tenantId: string,
  inspectionReportId: string,
  serial = 'SN-001',
  opts: {
    // body.emiResult — the declared disposition source; export sorts REWORK last.
    disposition?: string;
    // Override box.minOD so the export spec can assert a distinctive {{b_od}} value.
    boxMinOD?: unknown;
    // When false, all four final.* jacket-condition flags are 0 so {{jc_*}} render
    // as '' instead of 'X' (still gate-passing: the keys are present, just falsy).
    finalFlags?: boolean;
    // Override the serial's approvalStatus (defaults to the column default
    // NOT_INSPECTED). Lets the edit-guard spec park a serial in a specific
    // approval state; existing callers omit it and are unaffected.
    approvalStatus?: SerialApprovalStatus;
  } = {},
) {
  const inspectionData: Record<string, Record<string, unknown>> = {};
  for (const key of DRILL_PIPE_REQUIRED_KEYS) {
    const [group, field] = key.split('.');
    inspectionData[group] ??= {};
    inspectionData[group][field] = 1; // truthy, non-empty → passes the gate
  }
  // Gate: disposition resolves through the template's declared `disposition.source`,
  // which for DRILL_PIPE_REPORT is `["body.emiResult"]` (the single true location). Write
  // the disposition there so seeded serials pass the gate and the export REWORK-last sort
  // sees the value.
  inspectionData.body ??= {};
  inspectionData.body.emiResult = opts.disposition ?? 'ACCEPT';
  if (opts.boxMinOD !== undefined) {
    inspectionData.box.minOD = opts.boxMinOD;
  }
  if (opts.finalFlags === false) {
    inspectionData.final.isNew = 0;
    inspectionData.final.isPremium = 0;
    inspectionData.final.isC2 = 0;
    inspectionData.final.isScrap = 0;
  }

  return prisma.serialNumber.create({
    data: {
      tenantId,
      inspectionReportId,
      serial,
      inspectionData: inspectionData as never,
      approvalStatus: opts.approvalStatus,
    },
  });
}

/**
 * Seed a bare ChildReport under an inspection report. A ChildReport carries its own
 * status/type/version and a unique (tenantId, inspectionReportId, type) constraint, so
 * a report holds at most one child per type. The updateChildReportSerialNumber path
 * (Block 3b characterization) does not gate on the child's status, so this defaults to
 * a DRAFT REWORK child at version 1. (updateChildReportSerialNumber now DOES gate on
 * status — IN_INSPECTION only — so callers that write serials pass that status.)
 * FK-safe extension added for the child-reports spec.
 */
export function seedChildReport(
  prisma: PrismaService,
  tenantId: string,
  inspectionReportId: string,
  opts: {
    status?: ChildReportStatus;
    type?: ChildReportType;
    version?: number;
  } = {},
) {
  return prisma.childReport.create({
    data: {
      tenantId,
      inspectionReportId,
      type: opts.type ?? ChildReportType.REWORK,
      status: opts.status ?? ChildReportStatus.DRAFT,
      version: opts.version ?? 1,
    },
  });
}

/**
 * Seed one ChildReportSerialNumber join row — the exact entity
 * updateChildReportSerialNumber mutates. This table has NO version column and owns its
 * own inspectionData / disposition / approvalStatus, independent of the underlying
 * SerialNumber. Defaults leave inspectionData null and approvalStatus at the column
 * default NOT_INSPECTED, so a spec can drive the NOT_INSPECTED -> INSPECTED_DRAFT
 * auto-transition. FK-safe extension added for Block 3b.
 */
export function seedChildReportSerial(
  prisma: PrismaService,
  childReportId: string,
  serialNumberId: string,
  opts: {
    approvalStatus?: SerialApprovalStatus;
    disposition?: SerialDisposition;
    inspectionData?: Record<string, unknown>;
  } = {},
) {
  return prisma.childReportSerialNumber.create({
    data: {
      childReportId,
      serialNumberId,
      approvalStatus: opts.approvalStatus,
      disposition: opts.disposition,
      inspectionData: opts.inspectionData as never,
    },
  });
}
