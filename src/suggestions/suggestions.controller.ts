import { Body, Controller, Get, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { SuggestionsService } from './suggestions.service';

@Controller('suggestions')
@UseGuards(JwtAuthGuard)
export class SuggestionsController {
  constructor(private readonly suggestions: SuggestionsService) {}

  /** One suggestion for this person on a surface (phase 1: "workspace"). Never an error for the screen. */
  @Get('me')
  async me(@Request() req, @Query('surface') surface?: string) {
    return { suggestion: await this.suggestions.forMe(req.user.id, String(surface || 'workspace')) };
  }

  @Post('dismiss')
  async dismiss(@Request() req, @Body() body: { ruleKey?: string; scopeId?: string }) {
    await this.suggestions.dismiss(req.user.id, String(body?.ruleKey || ''), String(body?.scopeId || ''));
    return { ok: true };
  }
}
