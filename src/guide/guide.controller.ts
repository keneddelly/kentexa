import { Body, Controller, Get, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { GuideService } from './guide.service';

@Controller('guide')
@UseGuards(JwtAuthGuard)
export class GuideController {
  constructor(private readonly guide: GuideService) {}

  @Get('thread')
  getThread(@Request() req) {
    return this.guide.getThread(Number(req.user.id));
  }

  @Post('ask')
  ask(@Request() req, @Body() body: { question?: unknown }) {
    return this.guide.ask(Number(req.user.id), body?.question);
  }

  @Patch('preferences')
  setPreferences(@Request() req, @Body() body: { remindersEnabled?: unknown }) {
    if (typeof body?.remindersEnabled !== 'boolean') {
      return this.guide.setReminders(Number(req.user.id), false);
    }
    return this.guide.setReminders(Number(req.user.id), body.remindersEnabled);
  }
}
