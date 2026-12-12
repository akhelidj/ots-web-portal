import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Tool, ToolCategory } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { recordAudit } from '../common/audit';
import {
  CreateToolCategoryDto,
  CreateToolDto,
  UpdateToolCategoryDto,
  UpdateToolDto,
} from './dto/equipment.dto';
import { normalizeToolNumbers } from './tool-numbers';

export enum EquipmentAuditAction {
  CATEGORY_CREATE = 'TOOL_CATEGORY_CREATE',
  CATEGORY_UPDATE = 'TOOL_CATEGORY_UPDATE',
  CATEGORY_DELETE = 'TOOL_CATEGORY_DELETE',
  TOOL_CREATE = 'TOOL_CREATE',
  TOOL_UPDATE = 'TOOL_UPDATE',
  TOOL_DELETE = 'TOOL_DELETE',
}

export interface EquipmentInventory {
  categories: ToolCategory[];
  tools: Tool[];
}

type Changes = Record<string, { old: unknown; new: unknown }>;

const DUPLICATE_CATEGORY = 'A category with this name already exists.';
const DUPLICATE_TOOL = 'A tool with this name and number already exists.';

/**
 * The tenant's equipment inventory (ADR-0014): flat categories and the tools in them.
 * Reference data only — a report copies a picked `{ name, number }` into its own header
 * data, so nothing here is ever read back by a report and edits/deletes cannot change
 * history. Writes follow the optimistic-concurrency pattern (version compare, then a
 * guarded `updateMany` inside the transaction that also writes the audit row).
 */
@Injectable()
export class EquipmentService {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string): Promise<EquipmentInventory> {
    const [categories, tools] = await Promise.all([
      this.prisma.toolCategory.findMany({
        where: { tenantId },
        orderBy: { name: 'asc' },
      }),
      this.prisma.tool.findMany({
        where: { tenantId },
        orderBy: [{ name: 'asc' }, { number: 'asc' }],
      }),
    ]);
    return { categories, tools };
  }

  // ---- Categories ----

  async createCategory(
    tenantId: string,
    userId: string,
    dto: CreateToolCategoryDto,
  ) {
    const name = this.cleanName(dto.name);
    return this.guardUnique(DUPLICATE_CATEGORY, () =>
      this.prisma.$transaction(async (tx) => {
        const category = await tx.toolCategory.create({
          data: { tenantId, name },
        });
        await this.audit(tx, tenantId, userId, {
          entity: 'TOOL_CATEGORY',
          entityId: category.id,
          action: EquipmentAuditAction.CATEGORY_CREATE,
          detail: { name },
        });
        return category;
      }),
    );
  }

  async updateCategory(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdateToolCategoryDto,
  ) {
    const category = await this.findCategory(tenantId, id);
    this.assertVersion(category.version, dto.version);

    const data: Prisma.ToolCategoryUpdateManyMutationInput = {};
    const changes: Changes = {};
    if (dto.name !== undefined) {
      const name = this.cleanName(dto.name);
      if (name !== category.name) {
        data.name = name;
        changes.name = { old: category.name, new: name };
      }
    }
    if (dto.isActive !== undefined && dto.isActive !== category.isActive) {
      data.isActive = dto.isActive;
      changes.isActive = { old: category.isActive, new: dto.isActive };
    }
    if (Object.keys(changes).length === 0) return category;

    return this.guardUnique(DUPLICATE_CATEGORY, () =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.toolCategory.updateMany({
          where: { id, tenantId, version: dto.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (count === 0) throw new ConflictException('Version mismatch');
        await this.audit(tx, tenantId, userId, {
          entity: 'TOOL_CATEGORY',
          entityId: id,
          action: EquipmentAuditAction.CATEGORY_UPDATE,
          detail: changes,
        });
        return tx.toolCategory.findUniqueOrThrow({ where: { id } });
      }),
    );
  }

  /** Its tools are kept and become uncategorised (`onDelete: SetNull`). */
  async deleteCategory(tenantId: string, userId: string, id: string) {
    const category = await this.findCategory(tenantId, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.toolCategory.delete({ where: { id } });
      await this.audit(tx, tenantId, userId, {
        entity: 'TOOL_CATEGORY',
        entityId: id,
        action: EquipmentAuditAction.CATEGORY_DELETE,
        detail: { name: category.name },
      });
    });
    return { success: true };
  }

  // ---- Tools ----

  async createTool(tenantId: string, userId: string, dto: CreateToolDto) {
    const name = this.cleanName(dto.name);
    const number = normalizeToolNumbers(dto.number);
    if (dto.categoryId) await this.findCategory(tenantId, dto.categoryId);

    return this.guardUnique(DUPLICATE_TOOL, () =>
      this.prisma.$transaction(async (tx) => {
        const tool = await tx.tool.create({
          data: {
            tenantId,
            name,
            number,
            categoryId: dto.categoryId ?? null,
          },
        });
        await this.audit(tx, tenantId, userId, {
          entity: 'TOOL',
          entityId: tool.id,
          action: EquipmentAuditAction.TOOL_CREATE,
          detail: { name, number, categoryId: tool.categoryId },
        });
        return tool;
      }),
    );
  }

  async updateTool(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdateToolDto,
  ) {
    const tool = await this.findTool(tenantId, id);
    this.assertVersion(tool.version, dto.version);

    const data: Prisma.ToolUncheckedUpdateManyInput = {};
    const changes: Changes = {};
    const set = <K extends 'name' | 'number' | 'categoryId' | 'isActive'>(
      key: K,
      value: Tool[K],
    ) => {
      if (value !== tool[key]) {
        (data as Record<string, unknown>)[key] = value;
        changes[key] = { old: tool[key], new: value };
      }
    };
    if (dto.name !== undefined) set('name', this.cleanName(dto.name));
    if (dto.number !== undefined) {
      set('number', normalizeToolNumbers(dto.number));
    }
    if (dto.isActive !== undefined) set('isActive', dto.isActive);
    if (dto.categoryId !== undefined) {
      if (dto.categoryId !== null) {
        await this.findCategory(tenantId, dto.categoryId);
      }
      set('categoryId', dto.categoryId);
    }
    if (Object.keys(changes).length === 0) return tool;

    return this.guardUnique(DUPLICATE_TOOL, () =>
      this.prisma.$transaction(async (tx) => {
        const { count } = await tx.tool.updateMany({
          where: { id, tenantId, version: dto.version },
          data: { ...data, version: { increment: 1 } },
        });
        if (count === 0) throw new ConflictException('Version mismatch');
        await this.audit(tx, tenantId, userId, {
          entity: 'TOOL',
          entityId: id,
          action: EquipmentAuditAction.TOOL_UPDATE,
          detail: changes,
        });
        return tx.tool.findUniqueOrThrow({ where: { id } });
      }),
    );
  }

  async deleteTool(tenantId: string, userId: string, id: string) {
    const tool = await this.findTool(tenantId, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.tool.delete({ where: { id } });
      await this.audit(tx, tenantId, userId, {
        entity: 'TOOL',
        entityId: id,
        action: EquipmentAuditAction.TOOL_DELETE,
        detail: { name: tool.name, number: tool.number },
      });
    });
    return { success: true };
  }

  // ---- helpers ----

  private async findCategory(tenantId: string, id: string) {
    const category = await this.prisma.toolCategory.findUnique({
      where: { id },
    });
    if (!category || category.tenantId !== tenantId) {
      throw new NotFoundException('Category not found');
    }
    return category;
  }

  private async findTool(tenantId: string, id: string) {
    const tool = await this.prisma.tool.findUnique({ where: { id } });
    if (!tool || tool.tenantId !== tenantId) {
      throw new NotFoundException('Tool not found');
    }
    return tool;
  }

  private assertVersion(current: number, sent: number) {
    if (current !== sent) throw new ConflictException('Version mismatch');
  }

  private cleanName(raw: string): string {
    const name = raw.trim();
    if (!name) throw new BadRequestException('A name is required.');
    return name;
  }

  /** Turns the unique-index race (P2002) into the same 409 a pre-check would give. */
  private async guardUnique<T>(message: string, run: () => Promise<T>) {
    try {
      return await run();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(message);
      }
      throw error;
    }
  }

  private audit(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    entry: {
      entity: string;
      entityId: string;
      action: EquipmentAuditAction;
      detail: unknown;
    },
  ) {
    return recordAudit(tx, {
      tenantId,
      userId,
      entity: entry.entity,
      entityId: entry.entityId,
      action: entry.action,
      reason: `Data: ${JSON.stringify(entry.detail)}`,
    });
  }
}
