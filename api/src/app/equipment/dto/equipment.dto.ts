import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export const MAX_EQUIPMENT_NAME = 120;
/** A tool's `number` holds a `;` separated list of batch / serial numbers. */
export const MAX_TOOL_NUMBER = 1000;

export class CreateToolCategoryDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_EQUIPMENT_NAME)
  name!: string;
}

export class UpdateToolCategoryDto {
  /** The version the client last saw (optimistic concurrency). */
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_EQUIPMENT_NAME)
  name?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreateToolDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_EQUIPMENT_NAME)
  name!: string;

  /** The tool's own identifier (serial / asset tag); optional. */
  @IsOptional()
  @IsString()
  @MaxLength(MAX_TOOL_NUMBER)
  number?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;
}

export class UpdateToolDto {
  @IsInt()
  @Min(1)
  version!: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_EQUIPMENT_NAME)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_TOOL_NUMBER)
  number?: string;

  /** A category id to move the tool, or `null` to make it uncategorised. */
  @IsOptional()
  @IsUUID()
  categoryId?: string | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
