import {
  Injectable,
  Inject,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { XlsNormalizerService } from './xls-normalizer.service';
import {
  TokenExtractorService,
  ExtractedToken,
} from './token-extractor.service';
import {
  ATTACHMENT_STORAGE,
  AttachmentStorage,
} from '../storage/attachment-storage.types';

/** Read-only: the tokens of a stored workbook (`GET /templates/:id/tokens`), tenant scoped. */
@Injectable()
export class TemplateTokensService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly normalizer: XlsNormalizerService,
    private readonly extractor: TokenExtractorService,
    @Inject(ATTACHMENT_STORAGE)
    private readonly storage: AttachmentStorage,
  ) {}

  async getTokens(
    tenantId: string,
    templateId: string,
  ): Promise<ExtractedToken[]> {
    const template = await this.prisma.template.findUnique({
      where: { id: templateId },
      select: { tenantId: true, fileKey: true },
    });

    if (!template) {
      throw new NotFoundException('Template not found');
    }
    if (template.tenantId !== tenantId) {
      throw new ForbiddenException('Access denied');
    }

    const buffer = await this.storage.getTemplate(template.fileKey);
    if (!buffer) {
      throw new NotFoundException('Template file not found');
    }

    const normalized = this.normalizer.normalizeToXlsx(buffer);
    return this.extractor.extractTokens(normalized);
  }
}
