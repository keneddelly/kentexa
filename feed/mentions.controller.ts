import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/auth.guard';
import { MentionsService } from './mentions.service';

/** Composer: what an @ mention can point to, matching what the writer typed. Signed-in writers only. */
@Controller('mentions')
export class MentionsController {
  constructor(private readonly mentions: MentionsService) {}

  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Get('search')
  search(@Query('q') q?: string) {
    return this.mentions.search(String(q || ''));
  }
}
