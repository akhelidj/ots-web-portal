/**
 * Integration test — the equipment inventory (ADR-0014) against the real test Postgres.
 *
 * Proves: tenant isolation, the unique rules (category name; tool name + number), the
 * optimistic-concurrency contract (stale version → 409, nothing written), that a category
 * delete keeps its tools (uncategorised), cross-tenant category references are refused,
 * and that every write leaves an audit row.
 */
import { ConflictException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { EquipmentService } from './equipment.service';
import { resetInspectionDomain, seedTenant } from '../../../test/seed-helpers';

describe('EquipmentService [integration]', () => {
  let prisma: PrismaService;
  let service: EquipmentService;
  let tenantId: string;
  const userId = 'user-1';

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.onModuleInit();
    service = new EquipmentService(prisma);
  });

  // Users FK-block the tenant reset and every integration spec shares one database.
  const clearAll = async () => {
    await prisma.user.deleteMany();
    await resetInspectionDomain(prisma);
  };
  afterAll(async () => {
    await clearAll();
    await prisma?.onModuleDestroy();
  });
  beforeEach(async () => {
    await clearAll();
    tenantId = (await seedTenant(prisma)).id;
  });

  it('lists only the caller tenant, alphabetically', async () => {
    const other = (await seedTenant(prisma, 'Other tenant')).id;
    await service.createTool(tenantId, userId, { name: 'Zeta gauge' });
    await service.createTool(tenantId, userId, { name: 'Alpha caliper' });
    await service.createTool(other, userId, { name: 'Foreign tool' });

    const { tools, categories } = await service.list(tenantId);

    expect(tools.map((t) => t.name)).toEqual(['Alpha caliper', 'Zeta gauge']);
    expect(categories).toEqual([]);
  });

  it('trims names and numbers, and rejects a blank name', async () => {
    const tool = await service.createTool(tenantId, userId, {
      name: '  OD gauge ',
      number: ' SN-7 ',
    });
    expect(tool).toMatchObject({ name: 'OD gauge', number: 'SN-7' });

    await expect(
      service.createTool(tenantId, userId, { name: '   ' }),
    ).rejects.toThrow('A name is required.');
  });

  describe('uniqueness', () => {
    it('refuses a second category with the same name, per tenant', async () => {
      await service.createCategory(tenantId, userId, { name: 'Gauges' });
      await expect(
        service.createCategory(tenantId, userId, { name: 'Gauges' }),
      ).rejects.toBeInstanceOf(ConflictException);

      const other = (await seedTenant(prisma, 'Other tenant')).id;
      await expect(
        service.createCategory(other, userId, { name: 'Gauges' }),
      ).resolves.toMatchObject({ name: 'Gauges' });
    });

    it('allows the same tool name with a different number, refuses an exact duplicate', async () => {
      await service.createTool(tenantId, userId, {
        name: 'Caliper',
        number: '1',
      });
      await expect(
        service.createTool(tenantId, userId, { name: 'Caliper', number: '2' }),
      ).resolves.toBeDefined();
      await expect(
        service.createTool(tenantId, userId, { name: 'Caliper', number: '1' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('turns a rename onto an existing tool into a 409, not a 500', async () => {
      await service.createTool(tenantId, userId, { name: 'A' });
      const b = await service.createTool(tenantId, userId, { name: 'B' });
      await expect(
        service.updateTool(tenantId, userId, b.id, { version: 1, name: 'A' }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('optimistic concurrency', () => {
    it('bumps the version on a change and refuses a stale one', async () => {
      const tool = await service.createTool(tenantId, userId, { name: 'Old' });
      const renamed = await service.updateTool(tenantId, userId, tool.id, {
        version: tool.version,
        name: 'New',
      });
      expect(renamed).toMatchObject({ name: 'New', version: 2 });

      await expect(
        service.updateTool(tenantId, userId, tool.id, {
          version: tool.version,
          name: 'Stale write',
        }),
      ).rejects.toThrow('Version mismatch');
      const row = await prisma.tool.findUniqueOrThrow({
        where: { id: tool.id },
      });
      expect(row).toMatchObject({ name: 'New', version: 2 });
    });

    it('lets exactly one of two writers holding the same version win', async () => {
      const category = await service.createCategory(tenantId, userId, {
        name: 'Gauges',
      });
      const results = await Promise.allSettled([
        service.updateCategory(tenantId, userId, category.id, {
          version: 1,
          name: 'First',
        }),
        service.updateCategory(tenantId, userId, category.id, {
          version: 1,
          name: 'Second',
        }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(
        results.filter(
          (r) =>
            r.status === 'rejected' && r.reason instanceof ConflictException,
        ),
      ).toHaveLength(1);
    });

    it('is a no-op (no version bump, no audit) when nothing changes', async () => {
      const tool = await service.createTool(tenantId, userId, { name: 'Same' });
      const result = await service.updateTool(tenantId, userId, tool.id, {
        version: 1,
        name: 'Same',
      });
      expect(result.version).toBe(1);
      expect(
        await prisma.auditLog.count({ where: { action: 'TOOL_UPDATE' } }),
      ).toBe(0);
    });
  });

  describe('categories and tools together', () => {
    it('keeps a deleted category’s tools, uncategorised', async () => {
      const category = await service.createCategory(tenantId, userId, {
        name: 'Gauges',
      });
      const tool = await service.createTool(tenantId, userId, {
        name: 'OD gauge',
        categoryId: category.id,
      });

      await service.deleteCategory(tenantId, userId, category.id);

      const kept = await prisma.tool.findUniqueOrThrow({
        where: { id: tool.id },
      });
      expect(kept.categoryId).toBeNull();
    });

    it('moves a tool between categories and back to none', async () => {
      const a = await service.createCategory(tenantId, userId, { name: 'A' });
      const tool = await service.createTool(tenantId, userId, { name: 'T' });

      const moved = await service.updateTool(tenantId, userId, tool.id, {
        version: 1,
        categoryId: a.id,
      });
      expect(moved.categoryId).toBe(a.id);

      const cleared = await service.updateTool(tenantId, userId, tool.id, {
        version: 2,
        categoryId: null,
      });
      expect(cleared.categoryId).toBeNull();
    });

    it('refuses a category from another tenant', async () => {
      const other = (await seedTenant(prisma, 'Other tenant')).id;
      const foreign = await service.createCategory(other, userId, {
        name: 'Foreign',
      });
      await expect(
        service.createTool(tenantId, userId, {
          name: 'T',
          categoryId: foreign.id,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('deactivates a tool without deleting it', async () => {
      const tool = await service.createTool(tenantId, userId, { name: 'T' });
      const off = await service.updateTool(tenantId, userId, tool.id, {
        version: 1,
        isActive: false,
      });
      expect(off.isActive).toBe(false);
      expect((await service.list(tenantId)).tools).toHaveLength(1);
    });
  });

  describe('tenant isolation on writes', () => {
    it('404s another tenant’s tool and category on update and delete', async () => {
      const other = (await seedTenant(prisma, 'Other tenant')).id;
      const tool = await service.createTool(other, userId, { name: 'T' });
      const category = await service.createCategory(other, userId, {
        name: 'C',
      });

      await expect(
        service.updateTool(tenantId, userId, tool.id, {
          version: 1,
          name: 'x',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.deleteTool(tenantId, userId, tool.id),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.updateCategory(tenantId, userId, category.id, { version: 1 }),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.deleteCategory(tenantId, userId, category.id),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('writes one audit row per change, in the caller’s tenant', async () => {
    const category = await service.createCategory(tenantId, userId, {
      name: 'Gauges',
    });
    const tool = await service.createTool(tenantId, userId, { name: 'T' });
    await service.updateTool(tenantId, userId, tool.id, {
      version: 1,
      name: 'T2',
    });
    await service.deleteTool(tenantId, userId, tool.id);
    await service.deleteCategory(tenantId, userId, category.id);

    const rows = await prisma.auditLog.findMany({
      where: { tenantId },
      orderBy: { timestamp: 'asc' },
    });
    expect(rows.map((r) => r.action).sort()).toEqual(
      [
        'TOOL_CATEGORY_CREATE',
        'TOOL_CATEGORY_DELETE',
        'TOOL_CREATE',
        'TOOL_DELETE',
        'TOOL_UPDATE',
      ].sort(),
    );
    expect(rows.every((r) => r.userId === userId)).toBe(true);
  });
});
