/**
 * Integration test: the templates list says how many reports each version backs, so the
 * admin sees at a glance whether a version is in use (and what deleting it would take).
 */
import { PrismaService } from '../prisma/prisma.service';
import { TemplateService } from './template.service';
import { TemplateValidationService } from './template-validation.service';
import { LocalAttachmentStorage } from '../storage/local-attachment.storage';
import { InspectionReportsService } from '../inspection-reports/inspection-reports.service';
import { RevisionService } from '../revision/revision.service';
import {
  makeFilesServiceStub,
  resetInspectionDomain,
  seedActiveTemplate,
  seedCustomer,
  seedTenant,
} from '../../../test/seed-helpers';

/** Just enough of a definition for a report to be created against the template. */
const definition = (templateKey: string) => ({
  templateKey,
  templateVersion: 1,
  regions: [{ id: 'serials', marker: '{{sn}}' }],
  fields: [
    {
      key: 'remarks',
      label: 'Remarks',
      type: 'text',
      required: false,
      scope: 'header',
    },
  ],
});

describe('Template list report counts [integration]', () => {
  let prisma: PrismaService;
  let templates: TemplateService;
  let reports: InspectionReportsService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    templates = new TemplateService(
      prisma,
      new TemplateValidationService(),
      new LocalAttachmentStorage(),
    );
    reports = new InspectionReportsService(
      prisma,
      makeFilesServiceStub(),
      new RevisionService(prisma),
    );
  });
  afterAll(async () => {
    await resetInspectionDomain(prisma);
    await prisma?.onModuleDestroy();
  });
  beforeEach(async () => {
    await resetInspectionDomain(prisma);
  });

  it('counts the reports of each version, and 0 for a version nothing uses', async () => {
    const tenantId = (await seedTenant(prisma)).id;
    const customer = await seedCustomer(prisma, tenantId);
    await seedActiveTemplate(prisma, tenantId, 'USED', {
      definitionJson: definition('USED'),
    });
    await seedActiveTemplate(prisma, tenantId, 'UNUSED');
    for (const po of ['PO-1', 'PO-2']) {
      await reports.createReport(tenantId, 'u1', {
        customerId: customer.id,
        poNumber: po,
        templateKey: 'USED',
      });
    }

    const listed = await templates.getTemplates(tenantId);
    const count = (key: string) =>
      listed.find((t) => t.templateKey === key)?.reportCount;
    expect(count('USED')).toBe(2);
    expect(count('UNUSED')).toBe(0);
  });

  it("does not count another tenant's reports", async () => {
    const other = (await seedTenant(prisma, 'Other tenant')).id;
    const otherCustomer = await seedCustomer(prisma, other);
    await seedActiveTemplate(prisma, other, 'SHARED_KEY', {
      definitionJson: definition('SHARED_KEY'),
    });
    await reports.createReport(other, 'u9', {
      customerId: otherCustomer.id,
      poNumber: 'PO-X',
      templateKey: 'SHARED_KEY',
    });

    const mine = (await seedTenant(prisma, 'My tenant')).id;
    await seedActiveTemplate(prisma, mine, 'SHARED_KEY');

    const listed = await templates.getTemplates(mine);
    expect(
      listed.find((t) => t.templateKey === 'SHARED_KEY')?.reportCount,
    ).toBe(0);
  });
});
