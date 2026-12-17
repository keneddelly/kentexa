import { BadRequestException, Body, Controller, Get, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { VISITOR_RE } from '../behaviour/behaviour.service';
import { RecommendationsService } from './recommendations.service';

@Controller('recommendations')
export class RecommendationsController {
  constructor(private readonly recommendations: RecommendationsService) {}

  @Get()
  get(@Request() req, @Query('surface') surface: string) {
    return this.recommendations.forUser(Number(req.user?.id) || 0, surface);
  }

  @Get('preferences')
  @UseGuards(JwtAuthGuard)
  preferences(@Request() req) {
    return this.recommendations.preferences(Number(req.user.id));
  }

  @Patch('preferences')
  @UseGuards(JwtAuthGuard)
  setPreferences(@Request() req, @Body() body: { personalizedEnabled?: unknown }) {
    if (typeof body?.personalizedEnabled !== 'boolean') throw new BadRequestException('PERSONALIZED_ENABLED_MUST_BE_BOOLEAN');
    return this.recommendations.setPersonalization(Number(req.user.id), body.personalizedEnabled);
  }

  @Post('impressions')
  impressions(@Request() req, @Body() body: { surface?: string; items?: any[] }) {
    const userId = Number(req.user?.id) || null;
    const rawVisitor = req.headers?.['x-kx-visitor'];
    const visitorId = typeof rawVisitor === 'string' && VISITOR_RE.test(rawVisitor) ? rawVisitor : null;
    return this.recommendations.recordImpressions(userId, visitorId, String(body?.surface || ''), body?.items || []);
  }

  @Post('click')
  click(@Request() req, @Body() body: { surface?: string; type?: string; id?: number }) {
    const userId = Number(req.user?.id) || null;
    const rawVisitor = req.headers?.['x-kx-visitor'];
    const visitorId = typeof rawVisitor === 'string' && VISITOR_RE.test(rawVisitor) ? rawVisitor : null;
    return this.recommendations.recordClick(userId, visitorId, String(body?.surface || ''), String(body?.type || ''), Number(body?.id));
  }
}
