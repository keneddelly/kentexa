import { BadRequestException, Body, Controller, HttpCode, Injectable, Post, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { BehaviourService, VISITOR_RE } from './behaviour.service';

@Injectable()
class OptionalJwtAuthGuard extends JwtAuthGuard {
  handleRequest(err: any, user: any) {
    if (err) throw err;
    return user || null;
  }
}

@Controller('behaviour')
export class BehaviourController {
  constructor(private readonly behaviour: BehaviourService) {}

  /** Privacy-limited discovery signals from browser pages and searches. */
  @Post('record')
  @HttpCode(202)
  @UseGuards(OptionalJwtAuthGuard)
  record(@Request() req, @Body() body: { kind?: string; targetType?: string; targetId?: number; query?: string; resultCount?: number }) {
    const allowed = new Set(['profile', 'product', 'service', 'classified', 'post', 'community']);
    if (body?.kind === 'VIEW') {
      if (!allowed.has(String(body.targetType)) || !Number.isInteger(Number(body.targetId)) || Number(body.targetId) <= 0) throw new BadRequestException('INVALID_BEHAVIOUR_VIEW');
      this.behaviour.recordView(req, String(body.targetType), Number(body.targetId));
      return { accepted: true };
    }
    if (body?.kind === 'SEARCH') {
      const query = typeof body.query === 'string' ? body.query.trim().slice(0, 200) : '';
      if (!query) throw new BadRequestException('INVALID_BEHAVIOUR_SEARCH');
      this.behaviour.recordSearch(req, query, Math.max(0, Math.min(100000, Number(body.resultCount) || 0)), 'profile');
      return { accepted: true };
    }
    throw new BadRequestException('INVALID_BEHAVIOUR_EVENT');
  }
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
