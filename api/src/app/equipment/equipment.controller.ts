import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { AuthenticatedRequest } from '../common/authenticated-request';
import { EquipmentService } from './equipment.service';
import {
  CreateToolCategoryDto,
  CreateToolDto,
  UpdateToolCategoryDto,
  UpdateToolDto,
} from './dto/equipment.dto';

const MANAGERS = [UserRole.ADMIN, UserRole.SUPERVISOR] as const;

@UseGuards(RolesGuard)
@Controller('equipment')
export class EquipmentController {
  constructor(private readonly equipment: EquipmentService) {}

  // Everyone who fills in a report header needs the list for the picker.
  @Roles(
    UserRole.ADMIN,
    UserRole.SUPERVISOR,
    UserRole.INSPECTOR,
    UserRole.RECEIVER,
  )
  @Get()
  list(@Req() req: AuthenticatedRequest) {
    return this.equipment.list(req.user.tenantId);
  }

  @Roles(...MANAGERS)
  @Post('categories')
  createCategory(
    @Req() req: AuthenticatedRequest,
    @Body() dto: CreateToolCategoryDto,
  ) {
    return this.equipment.createCategory(
      req.user.tenantId,
      req.user.sub || req.user.id,
      dto,
    );
  }

  @Roles(...MANAGERS)
  @Patch('categories/:id')
  updateCategory(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateToolCategoryDto,
  ) {
    return this.equipment.updateCategory(
      req.user.tenantId,
      req.user.sub || req.user.id,
      id,
      dto,
    );
  }

  @Roles(...MANAGERS)
  @Delete('categories/:id')
  deleteCategory(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.equipment.deleteCategory(
      req.user.tenantId,
      req.user.sub || req.user.id,
      id,
    );
  }

  @Roles(...MANAGERS)
  @Post('tools')
  createTool(@Req() req: AuthenticatedRequest, @Body() dto: CreateToolDto) {
    return this.equipment.createTool(
      req.user.tenantId,
      req.user.sub || req.user.id,
      dto,
    );
  }

  @Roles(...MANAGERS)
  @Patch('tools/:id')
  updateTool(
    @Req() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() dto: UpdateToolDto,
  ) {
    return this.equipment.updateTool(
      req.user.tenantId,
      req.user.sub || req.user.id,
      id,
      dto,
    );
  }

  @Roles(...MANAGERS)
  @Delete('tools/:id')
  deleteTool(@Req() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.equipment.deleteTool(
      req.user.tenantId,
      req.user.sub || req.user.id,
      id,
    );
  }
}
