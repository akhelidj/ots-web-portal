import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  Query,
  Request,
  BadRequestException,
  UseGuards,
} from '@nestjs/common';
import { ChildReportsService } from './child-reports.service';
import { ChildReportStatus, SerialDisposition, UserRole } from '@prisma/client';
import { InspectionData } from '../common/inspection-data.types';
import { AuthenticatedRequest } from '../common/authenticated-request';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

/** Everyone who works a child report; a CUSTOMER and a RECEIVER only read (GET). */
const CHILD_WRITERS = [UserRole.ADMIN, UserRole.SUPERVISOR, UserRole.INSPECTOR];

/** A CUSTOMER only ever sees their own customer's reports; staff are unscoped. */
function customerScope(req: AuthenticatedRequest): string | undefined {
  return req.user.role === UserRole.CUSTOMER
    ? (req.user.customerId ?? '')
    : undefined;
}

@UseGuards(RolesGuard)
@Controller()
export class ChildReportsController {
  constructor(private readonly childReportsService: ChildReportsService) {}

  @Roles(...CHILD_WRITERS)
  @Post('inspection-reports/:id/child-reports/sync-rework')
  async syncReworkChildReport(
    @Request() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    if (!id) {
      throw new BadRequestException(
        'Inspection Report ID is required for sync.',
      );
    }
    return this.childReportsService.syncReworkChildReport(
      req.user.tenantId,
      id,
    );
  }

  @Get('child-reports')
  async getChildReports(
    @Request() req: AuthenticatedRequest,
    @Query('inspectionReportId') reportId: string,
  ) {
    if (!reportId) {
      throw new BadRequestException('inspectionReportId is required');
    }
    return this.childReportsService.getChildReports(
      req.user.tenantId,
      reportId,
      customerScope(req),
    );
  }

  @Get('child-reports/:id')
  async getChildReport(
    @Request() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.childReportsService.getChildReportById(
      req.user.tenantId,
      id,
      customerScope(req),
    );
  }

  @Get('child-reports/:id/transitions')
  async getChildTransitions(
    @Request() req: AuthenticatedRequest,
    @Param('id') id: string,
  ) {
    return this.childReportsService.getTransitions(
      req.user.tenantId,
      id,
      customerScope(req),
      req.user.role === UserRole.CUSTOMER,
    );
  }

  @Roles(...CHILD_WRITERS)
  @Patch('child-reports/:id')
  async updateChildReport(
    @Request() req: AuthenticatedRequest,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.childReportsService.updateChildReport(
      req.user.tenantId,
      id,
      req.user.userId,
      {
        status: body['status'] as ChildReportStatus,
        notes: body['notes'] as string,
      },
      body['version'] as number,
    );
  }

  @Roles(...CHILD_WRITERS)
  @Patch('child-reports/:id/serial-numbers/:snId')
  async updateChildReportSerialNumber(
    @Request() req: AuthenticatedRequest,
    @Param('id') childReportId: string,
    @Param('snId') serialNumberId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.childReportsService.updateChildReportSerialNumber(
      req.user.tenantId,
      childReportId,
      serialNumberId,
      {
        inspectionData: body['inspectionData'] as InspectionData,
        disposition: body['disposition'] as SerialDisposition,
      },
    );
  }
}
