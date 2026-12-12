import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateToolCategoryDto,
  CreateToolDto,
  UpdateToolCategoryDto,
  UpdateToolDto,
} from './dto/equipment.dto';

const UUID = '7d9f3b0e-5b8a-4d7e-9c1f-2a6b8e4c1d3a';

async function problems<T extends object>(
  cls: new () => T,
  body: unknown,
): Promise<string[]> {
  const errors = await validate(plainToInstance(cls, body) as object, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((e) => e.property).sort();
}

describe('equipment DTOs', () => {
  it('requires a name on create, and bounds its length', async () => {
    expect(await problems(CreateToolCategoryDto, {})).toEqual(['name']);
    expect(await problems(CreateToolCategoryDto, { name: '' })).toEqual([
      'name',
    ]);
    expect(
      await problems(CreateToolCategoryDto, { name: 'x'.repeat(121) }),
    ).toEqual(['name']);
    expect(await problems(CreateToolCategoryDto, { name: 'Gauges' })).toEqual(
      [],
    );
  });

  it('keeps number optional but bounded, and categoryId a UUID', async () => {
    expect(await problems(CreateToolDto, { name: 'OD gauge' })).toEqual([]);
    expect(
      await problems(CreateToolDto, { name: 'T', number: 'x'.repeat(1001) }),
    ).toEqual(['number']);
    expect(
      await problems(CreateToolDto, { name: 'T', categoryId: 'nope' }),
    ).toEqual(['categoryId']);
    expect(
      await problems(CreateToolDto, { name: 'T', categoryId: UUID }),
    ).toEqual([]);
  });

  it('requires a positive integer version on every update', async () => {
    expect(await problems(UpdateToolDto, { name: 'x' })).toEqual(['version']);
    expect(await problems(UpdateToolDto, { version: 0 })).toEqual(['version']);
    expect(await problems(UpdateToolDto, { version: 1.5 })).toEqual([
      'version',
    ]);
    expect(await problems(UpdateToolCategoryDto, { version: 1 })).toEqual([]);
  });

  it('accepts null categoryId on a tool update (uncategorise) but not a blank name', async () => {
    expect(
      await problems(UpdateToolDto, { version: 1, categoryId: null }),
    ).toEqual([]);
    expect(await problems(UpdateToolDto, { version: 1, name: '' })).toEqual([
      'name',
    ]);
  });

  it('rejects fields the DTO does not declare (no tenantId smuggling)', async () => {
    expect(
      await problems(CreateToolDto, { name: 'T', tenantId: 'other' }),
    ).toEqual(['tenantId']);
  });
});
