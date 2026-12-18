import { Body, Controller, Get, Header, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { AudienceEmailCampaignService } from './audience-email-campaign.service';
@Controller('audience-email-campaigns')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AudienceEmailCampaignController {
  constructor(private readonly service: AudienceEmailCampaignService) {}
  @Get('admin') list() { return this.service.list(); }
  @Post('admin') create(@Body() body:any,@Req() req:any) { return this.service.create(body,Number(req.user?.id)||undefined); }
  @Get('admin/:id/preview') preview(@Param('id',ParseIntPipe) id:number) { return this.service.preview(id); }
  @Post('admin/:id/queue') queue(@Param('id',ParseIntPipe) id:number) { return this.service.queue(id); }
  @Post('admin/:id/cancel') cancel(@Param('id',ParseIntPipe) id:number) { return this.service.cancel(id); }
}
@Controller('audience-subscribers')
export class AudienceEmailUnsubscribeController {
  constructor(private readonly service: AudienceEmailCampaignService) {}
  @Get('unsubscribe')
  @Header('Content-Type','text/html; charset=utf-8')
  page(@Query('token') token:string) { return this.service.unsubscribePage(token); }
  @Post('unsubscribe')
  @Header('Content-Type','text/html; charset=utf-8')
  async unsubscribe(@Body('token') bodyToken:string,@Query('token') queryToken:string) {
    await this.service.unsubscribe(bodyToken || queryToken);
    return '<!doctype html><html><body style="font-family:Arial;max-width:520px;margin:48px auto;padding:20px"><h2>You have been unsubscribed.</h2><p>Kentexa will no longer send you marketing emails.</p></body></html>';
  }
}