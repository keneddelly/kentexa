import { BadRequestException, Body, Controller, Delete, Get, Patch, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { GuideService } from './guide.service';

@Controller('guide')
@UseGuards(JwtAuthGuard)
export class GuideController {
  constructor(private readonly guide: GuideService) {}

  @Get('thread')
  getThread(@Request() req) { return this.guide.getThread(Number(req.user.id)); }

  @Delete('thread')
  clearThread(@Request() req) { return this.guide.clearThread(Number(req.user.id)); }

  @Get('unread-count')
  getUnreadCount(@Request() req) { return this.guide.getUnreadCount(Number(req.user.id)); }

  @Post('ask')
  ask(@Request() req, @Body() body: { question?: unknown }) {
    return this.guide.ask(Number(req.user.id), body?.question);
  }

  @Patch('preferences')
  setPreferences(@Request() req, @Body() body: { remindersEnabled?: unknown }) {
    if (typeof body?.remindersEnabled !== 'boolean') throw new BadRequestException('REMINDERS_ENABLED_MUST_BE_BOOLEAN');
    return this.guide.setReminders(Number(req.user.id), body.remindersEnabled);
  }
}
