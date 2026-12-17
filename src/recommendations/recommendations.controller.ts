import { BadRequestException, Body, Controller, Get, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RecommendationsService } from './recommendations.service';

@Controller('recommendations')
@UseGuards(JwtAuthGuard)
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  @Get()
  get(@Request() req, @Query('surface') surface: string) {
    return this.recommendations.forUser(Number(req.user.id), surface);
  }

  @Get('preferences')
  preferences(@Request() req) {
    return this.recommendations.preferences(Number(req.user.id));
  }

  @Patch('preferences')
  setPreferences(@Request() req, @Body() body: { personalizedEnabled?: unknown }) {
    if (typeof body?.personalizedEnabled !== 'boolean') throw new BadRequestException('PERSONALIZED_ENABLED_MUST_BE_BOOLEAN');
    return this.recommendations.setPersonalization(Number(req.user.id), body.personalizedEnabled);
  }

  @Post('impressions')
  impressions(@Request() req, @Body() body: { surface?: string; items?: any[] }) {
    return this.recommendations.recordImpressions(Number(req.user.id), String(body?.surface || ''), body?.items || []);
  }

  @Post('click')
  click(@Request() req, @Body() body: { surface?: string; type?: string; id?: number }) {
    return this.recommendations.recordClick(Number(req.user.id), String(body?.surface || ''), String(body?.type || ''), Number(body?.id));
  }
}
