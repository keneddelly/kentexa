import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { GrowthService } from './growth.service';

/**
 * Kentexa Growth Representative, admin only (issue #510). Phase 1 sends nothing: the system records
 * prospects, scores, drafts and approvals; a person sends each approved message by hand and marks it sent.
 */
@Controller('growth')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class GrowthController {
  constructor(private readonly growth: GrowthService) {}

  @Get('knowledge')
  knowledge() { return this.growth.knowledge(); }

  @Get('leads')
  leads() { return this.growth.listLeads(); }

  @Post('leads')
  addLead(@Body() body: any, @Request() req: any) { return this.growth.addLead(req.user.id, body); }

  @Patch('leads/:id')
  updateLead(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.growth.updateLead(id, req.user.id, body);
  }

  @Post('leads/:id/score')
  score(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.growth.scoreLeadById(id, req.user.id, body?.dimensions ?? {});
  }

  @Get('drafts')
  drafts(@Query('status') status?: string) { return this.growth.listDrafts(status); }

  @Post('leads/:id/drafts')
  draft(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.growth.createDraft(id, req.user.id, body);
  }

  @Post('drafts/:id/submit')
  submit(@Param('id', ParseIntPipe) id: number, @Request() req: any) { return this.growth.submitDraft(id, req.user.id); }

  @Post('drafts/:id/approve')
  approve(@Param('id', ParseIntPipe) id: number, @Request() req: any) { return this.growth.approveDraft(id, req.user.id); }

  @Post('drafts/:id/reject')
  reject(@Param('id', ParseIntPipe) id: number, @Request() req: any) { return this.growth.rejectDraft(id, req.user.id); }

  @Post('drafts/:id/sent')
  sent(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.growth.markSentByHand(id, req.user.id, body?.note);
  }

  @Get('dnc')
  dnc() { return this.growth.listDnc(); }

  @Post('dnc')
  addDnc(@Body() body: any, @Request() req: any) { return this.growth.addDnc(req.user.id, body); }
}
