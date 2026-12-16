/**
 * Integration test — the create / template-binding path (the multi-template seam).
 * Runs under the `test-integration` target against the dedicated test Postgres
 * (docker-compose.test.yml → ots_test on 5433). Real PrismaService, real
 * persistence; the DB safety guard in api/test/integration-env.ts has already
 * validated DATABASE_URL before this file loads.
 *
 * The two create paths:
 *
 *  - InspectionReportsService.createReport (the LIVE, controller-reachable path) NOW
 *    honors the caller's templateKey (the consumption picker).
 *    CreateInspectionReportDto carries templateKey; createReport resolves the newest
 *    ACTIVE version of THAT key and binds the report to it, with the definitionJson
 *    guard as backstop. This retires the former DRILL_PIPE_REPORT hardcode. These tests
 *    prove the live path is multi-template: drill pipe still works, a non-drill-pipe
 *    defined template binds, and unknown / undefined keys are rejected.
 *

 */
import { PrismaService } from '../prisma/prisma.service';
import { InspectionReportsService } from './inspection-reports.service';
import { RevisionService } from '../revision/revision.service';
import {
  seedTenant,
  seedCustomer,
  seedActiveTemplate,
  resetInspectionDomain,
  makeFilesServiceStub,
} from '../../../test/seed-helpers';

describe('Create / template-binding path (multi-template seam) [integration]', () => {
  let prisma: PrismaService;
  let reportsService: InspectionReportsService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();

    reportsService = new InspectionReportsService(
      prisma,
      makeFilesServiceStub(),
      new RevisionService(),
    );
  });

  afterAll(async () => {
    await prisma?.onModuleDestroy();
  });

  beforeEach(() => resetInspectionDomain(prisma));

  describe('InspectionReportsService.createReport (live picker path)', () => {
    it('drill-pipe UNCHANGED: creating a DRILL_PIPE_REPORT still binds to that template', async () => {
      // The existing drill-pipe flow must behave exactly as before now that the key is
      // chosen rather than hardcoded — the picker sends 'DRILL_PIPE_REPORT'.
      const tenant = await seedTenant(prisma);
      const customer = await seedCustomer(prisma, tenant.id);
      const template = await seedActiveTemplate(
        prisma,
        tenant.id,
        'DRILL_PIPE_REPORT',
      );

      const report = await reportsService.createReport(tenant.id, 'user-1', {
        customerId: customer.id,
        poNumber: 'PO-0001',
        templateKey: 'DRILL_PIPE_REPORT',
      });

      expect(report.templateKey).toBe('DRILL_PIPE_REPORT');
      expect(report.templateVersion).toBe(template.templateVersion);
      expect(report.templateHash).toBe(template.hash);
    });

    it('DECISIVE (finish line): a report is created against a NON-drill-pipe DEFINED template', async () => {
      // The proof this whole engagement builds to: report creation is no longer
      // drill-pipe-locked. Seed BOTH a drill-pipe template AND a defined non-drill-pipe
      // one; request the non-drill-pipe key; the report must bind to THAT template — not
      // fall back to drill pipe.
      const tenant = await seedTenant(prisma);
      const customer = await seedCustomer(prisma, tenant.id);
      await seedActiveTemplate(prisma, tenant.id, 'DRILL_PIPE_REPORT');
      const flat = await seedActiveTemplate(prisma, tenant.id, 'CASING_FLAT', {
        definitionJson: {
          formatVersion: 1,
          templateKey: 'CASING_FLAT',
          templateVersion: 1,
          regions: [],
          fields: [],
          export: { global: [], regions: {} },
        },
      });

      const report = await reportsService.createReport(tenant.id, 'user-1', {
        customerId: customer.id,
        poNumber: 'PO-FLAT-1',
        templateKey: 'CASING_FLAT',
      });

      expect(report.templateKey).toBe('CASING_FLAT'); // bound to the CHOSEN template
      expect(report.templateKey).not.toBe('DRILL_PIPE_REPORT'); // not a drill-pipe fallback
      expect(report.templateVersion).toBe(flat.templateVersion);
      expect(report.templateHash).toBe(flat.hash);
    });

    it('rejects an unknown templateKey — clear 400, nothing created', async () => {
      const tenant = await seedTenant(prisma);
      const customer = await seedCustomer(prisma, tenant.id);
      await seedActiveTemplate(prisma, tenant.id, 'DRILL_PIPE_REPORT');

      await expect(
        reportsService.createReport(tenant.id, 'user-1', {
          customerId: customer.id,
          poNumber: 'PO-UNKNOWN',
          templateKey: 'NO_SUCH_TEMPLATE',
        }),
      ).rejects.toThrow(
        /No active, approved template found for NO_SUCH_TEMPLATE/,
      );

      const count = await prisma.inspectionReport.count({
        where: { tenantId: tenant.id },
      });
      expect(count).toBe(0); // nothing persisted
    });

    it('GUARD BACKSTOP: rejects a key whose ACTIVE template has no definition', async () => {
      // The picker only offers defined templates, but a caller can name an undefined key
      // directly — the definitionJson guard is the defense-in-depth backstop.
      const tenant = await seedTenant(prisma);
      const customer = await seedCustomer(prisma, tenant.id);
      await seedActiveTemplate(prisma, tenant.id, 'UNDEFINED_TEMPLATE', {
        definitionJson: null, // ACTIVE but no definition
      });

      await expect(
        reportsService.createReport(tenant.id, 'user-1', {
          customerId: customer.id,
          poNumber: 'PO-UNDEF',
          templateKey: 'UNDEFINED_TEMPLATE',
        }),
      ).rejects.toThrow(/has no definition yet and cannot be used/);
    });

    it('GATE BACKSTOP: rejects a key whose ACTIVE, defined template is not yet APPROVED', async () => {
      // The picker already hides an unvalidated template, but a caller can name the key
      // directly — so the approval gate is enforced in createReport's own WHERE too, not
      // only in getAvailableTemplates. Without this, a supervisor could bypass admin
      // validation by posting the key straight at the create endpoint.
      const tenant = await seedTenant(prisma);
      const customer = await seedCustomer(prisma, tenant.id);
      await seedActiveTemplate(prisma, tenant.id, 'AWAITING_VALIDATION', {
        approvalStatus: 'PENDING_APPROVAL',
        definitionJson: {
          formatVersion: 1,
          regions: [],
          fields: [],
          export: { global: [], regions: {} },
        },
      });

      await expect(
        reportsService.createReport(tenant.id, 'user-1', {
          customerId: customer.id,
          poNumber: 'PO-PENDING',
          templateKey: 'AWAITING_VALIDATION',
        }),
      ).rejects.toThrow(
        /No active, approved template found for AWAITING_VALIDATION/,
      );

      const count = await prisma.inspectionReport.count({
        where: { tenantId: tenant.id },
      });
      expect(count).toBe(0); // nothing persisted
    });

    it('rejects a missing/empty templateKey with a clear 400', async () => {
      const tenant = await seedTenant(prisma);
      const customer = await seedCustomer(prisma, tenant.id);
      await seedActiveTemplate(prisma, tenant.id, 'DRILL_PIPE_REPORT');

      await expect(
        reportsService.createReport(tenant.id, 'user-1', {
          customerId: customer.id,
          poNumber: 'PO-NOKEY',
          templateKey: '   ',
        }),
      ).rejects.toThrow(/templateKey is required/);
    });
  });
});
