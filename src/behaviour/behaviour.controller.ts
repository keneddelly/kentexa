import { Body, Controller, HttpCode, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { BehaviourService, VISITOR_RE } from './behaviour.service';

@Controller('behaviour')
export class BehaviourController {
  constructor(private readonly behaviour: BehaviourService) {}

  /** Signed-in person claims the guest history recorded on this device. */
  @Post('claim-visitor')
  @HttpCode(200)
  @UseGuards(JwtAuthGuard)
  async claimVisitor(@Request() req, @Body() body: { visitorId?: string }) {
    const visitorId = typeof body?.visitorId === 'string' && VISITOR_RE.test(body.visitorId) ? body.visitorId : '';
    const claimed = await this.behaviour.claimVisitor(req.user.id, visitorId);
    return { claimed };
  }
}
