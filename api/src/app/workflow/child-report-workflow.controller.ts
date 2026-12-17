import { Controller, Post, Get, Body, Param, Req } from '@nestjs/common';
import { ChildReportWorkflowService } from './child-report-workflow.service';
import { ChildReportStatus } from '@prisma/client';
import { AuthenticatedRequest } from '../common/authenticated-request';

interface TransitionRequestDto {
  toStatus: ChildReportStatus;
  version: number;
  reason?: string;
}

@Controller('child-reports')
export class ChildReportWorkflowController {
  constructor(private workflowService: ChildReportWorkflowService) {}

  @Post(':id/transition')
  async transition(
    @Param('id') id: string,
    @Body() body: TransitionRequestDto,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = req.user;
    return this.workflowService.transition(
      user,
      id,
      body.toStatus,
      body.version,
      body.reason,
    );
  }

  @Get(':id/transitions/available')
  async getAvailableTransitions(
    @Param('id') id: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const user = req.user;
    return this.workflowService.getAvailableTransitions(user, id);
  }
}
