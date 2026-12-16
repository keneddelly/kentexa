import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { GuideService } from './guide.service';

@Controller('guide')
@UseGuards(JwtAuthGuard)
export class GuideController {
  constructor(private readonly guide: GuideService) {}

  @Post('ask')
  ask(@Body() body: { question?: unknown }) {
    return this.guide.ask(body?.question);
  }
}
