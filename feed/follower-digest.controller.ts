import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { FollowerDigestService } from './follower-digest.service';
import { escapeHtml } from './follower-digest';
import { BACKEND_URL } from '../config/urls.config';

/** The unsubscribe page: a button, so link scanners never switch the digest off by themselves. */
function digestUnsubscribePage(state: 'ask' | 'done', actionUrl: string): string {
  const body =
    state === 'done'
      ? '<h1 style="font-size:20px;">Umeondolewa</h1><p style="color:#536471;line-height:1.6;">Hutapokea tena barua za machapisho mapya. You will no longer receive the post digest.</p>'
      : `<h1 style="font-size:20px;">Acha kupokea barua hizi?</h1><p style="color:#536471;line-height:1.6;">Bonyeza kitufe hapa chini kuacha kupokea barua za machapisho mapya. Press the button to stop the post digest.</p>
         <form method="post" action="${escapeHtml(actionUrl)}"><button type="submit" style="height:42px;padding:0 20px;border:none;border-radius:21px;background:#0f1419;color:#fff;font-weight:700;font-size:15px;cursor:pointer;">Acha kupokea</button></form>`;
  return `<!doctype html><html lang="sw"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KenteXa</title></head>
<body style="margin:0;font-family:Arial,Helvetica,sans-serif;background:#f5f7fb;color:#0f1419;">
<div style="max-width:460px;margin:40px auto;padding:24px;background:#fff;border:1px solid #e6ecf0;border-radius:16px;">
<div style="font-size:22px;font-weight:900;">Kente<span style="color:#1d4ed8;">Xa</span></div>
${body}
</div></body></html>`;
}

/** Follower post digest: unsubscribe (public, signed link), and the person's own on/off setting. */
@Controller('email/digest')
export class FollowerDigestController {
  constructor(private readonly digest: FollowerDigestService) {}

  @Get('unsubscribe')
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  unsubscribeAsk(@Query('t') t?: string) {
    const token = encodeURIComponent(String(t || '').slice(0, 200));
    return digestUnsubscribePage('ask', `${BACKEND_URL.replace(/\/$/, '')}/email/digest/unsubscribe?t=${token}`);
  }

  /** The button, and mail apps' one-click unsubscribe (List-Unsubscribe-Post). */
  @Post('unsubscribe')
  @HttpCode(200)
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async unsubscribe(@Query('t') t?: string) {
    await this.digest.unsubscribe(t);
    return digestUnsubscribePage('done', '');
  }

  @Get('preference')
  @UseGuards(JwtAuthGuard)
  preference(@Request() req: any) {
    return this.digest.getPreference(req.user.id);
  }

  @Patch('preference')
  @UseGuards(JwtAuthGuard)
  setPreference(@Body() body: { enabled?: unknown }, @Request() req: any) {
    if (typeof body?.enabled !== 'boolean') throw new BadRequestException('enabled must be true or false');
    return this.digest.setPreference(req.user.id, body.enabled);
  }
}
