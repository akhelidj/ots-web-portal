/**
 * Integration test: the Define wizard's saved draft.
 *
 * A draft is work in progress kept without validation so an author can leave and resume.
 * It must never make a template usable, must not survive the real definition, must not
 * leak across tenants, and must not be accepted for a template that is already defined.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TemplateDefinitionService } from './template-definition.service';
import { TemplateService } from './template.service';
import { TemplateValidationService } from './template-validation.service';
import { XlsNormalizerService } from './xls-normalizer.service';
import { TokenExtractorService } from './token-extractor.service';
import { LocalAttachmentStorage } from '../storage/local-attachment.storage';
import {
  resetInspectionDomain,
  seedTenant,
  seedTemplateWorkbook,
} from '../../../test/seed-helpers';
import { baseDto } from '../../../test/template-dto.fixture';

const BYTES = readFileSync(
  resolve(__dirname, '../../../scripts/valid-template-signed.xlsx'),
);

describe('Template draft [integration]', () => {
  let prisma: PrismaService;
  let service: TemplateDefinitionService;
  let templates: TemplateService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    const storage = new LocalAttachmentStorage();
    service = new TemplateDefinitionService(
      prisma,
      new XlsNormalizerService(),
      new TokenExtractorService(),
      storage,
    );
    templates = new TemplateService(
      prisma,
      new TemplateValidationService(),
      storage,
    );
  });
  afterAll(async () => {
    await resetInspectionDomain(prisma);
    await prisma?.onModuleDestroy();
  });

  let tenantId: string;
  let templateId: string;
  beforeEach(async () => {
    await resetInspectionDomain(prisma);
    tenantId = (await seedTenant(prisma)).id;
    const fileKey = await seedTemplateWorkbook(tenantId, 'DRAFTY', BYTES);
    templateId = (
      await prisma.template.create({
        data: {
          tenantId,
          templateKey: 'DRAFTY',
          templateVersion: 1,
          status: 'ACTIVE',
          fileKey,
          hash: 'h',
          changeNote: 'seed',
          createdById: 'seed-user',
        },
        select: { id: true },
      })
    ).id;
  });

  const draft = { step: 2, rows: [{ token: '{{a}}', label: '' }] };

  it('saves without validation and returns it with the definition read', async () => {
    await service.saveDraft(tenantId, templateId, draft, 'u1');
    const read = await service.getDefinition(tenantId, templateId);
    expect(read.definitionJson).toBeNull();
    expect(read.draft?.data).toEqual(draft);
    expect(read.draft?.savedById).toBe('u1');
    expect(read.draft?.savedAt).toBeInstanceOf(Date);
  });

  it('a later save replaces the earlier one', async () => {
    await service.saveDraft(tenantId, templateId, draft, 'u1');
    await service.saveDraft(tenantId, templateId, { step: 3 }, 'u2');
    const read = await service.getDefinition(tenantId, templateId);
    expect(read.draft?.data).toEqual({ step: 3 });
    expect(read.draft?.savedById).toBe('u2');
  });

  it('a draft never makes the template usable and shows in the list as saved work', async () => {
    await service.saveDraft(tenantId, templateId, draft, 'u1');
    const row = await prisma.template.findUniqueOrThrow({
      where: { id: templateId },
    });
    expect(row.definitionJson).toBeNull();
    const listed = await templates.getTemplates(tenantId);
    expect(listed[0]?.draftSavedAt).toBeInstanceOf(Date);
    expect(listed[0]?.definitionJson).toBeNull();
    expect(JSON.stringify(listed)).not.toContain('draftJson');
  });

  it('discard removes it and is safe to repeat', async () => {
    await service.saveDraft(tenantId, templateId, draft, 'u1');
    await service.discardDraft(tenantId, templateId);
    await service.discardDraft(tenantId, templateId);
    expect(
      (await service.getDefinition(tenantId, templateId)).draft,
    ).toBeNull();
  });

  it('defining the template clears the draft in the same write', async () => {
    await service.saveDraft(tenantId, templateId, draft, 'u1');
    await service.defineTemplate(tenantId, templateId, baseDto(), 'u1');
    const row = await prisma.template.findUniqueOrThrow({
      where: { id: templateId },
    });
    expect(row.definitionJson).not.toBeNull();
    expect(row.draftJson).toBeNull();
    expect(row.draftSavedAt).toBeNull();
    expect(
      (await service.getDefinition(tenantId, templateId)).draft,
    ).toBeNull();
  });

  it('a failed define keeps the draft', async () => {
    await service.saveDraft(tenantId, templateId, draft, 'u1');
    const bad = baseDto();
    bad.fields[0]!.token = '{{not_in_sheet}}';
    await expect(
      service.defineTemplate(tenantId, templateId, bad, 'u1'),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(
      (await service.getDefinition(tenantId, templateId)).draft?.data,
    ).toEqual(draft);
  });

  it('refuses a draft for a template that is already defined', async () => {
    await service.defineTemplate(tenantId, templateId, baseDto(), 'u1');
    await expect(
      service.saveDraft(tenantId, templateId, draft, 'u1'),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects a non-object or oversized draft', async () => {
    for (const bad of [null, 'x', 5, [1, 2]]) {
      await expect(
        service.saveDraft(tenantId, templateId, bad, 'u1'),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(
      service.saveDraft(
        tenantId,
        templateId,
        { big: 'x'.repeat(500_000) },
        'u1',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('another tenant cannot overwrite or discard it', async () => {
    await service.saveDraft(tenantId, templateId, draft, 'u1');
    const other = (await seedTenant(prisma, 'other tenant')).id;
    await expect(
      service.saveDraft(other, templateId, { hijack: true }, 'x'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.discardDraft(other, templateId),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(
      (await service.getDefinition(tenantId, templateId)).draft?.data,
    ).toEqual(draft);
  });
});
