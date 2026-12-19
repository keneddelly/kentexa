import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DataSource } from 'typeorm';
import { verifyEmailDigestToken } from './email-digest';

/** Public one-click unsubscribe from the social email digest. */
@Controller('notifications/email-digest')
export class EmailDigestController {
  constructor(private readonly db: DataSource) {}

  @Get('unsubscribe')
  async unsubscribe(@Query('token') token: string, @Res() res: Response) {
    const userId = verifyEmailDigestToken(token, process.env.JWT_SECRET || '');
    if (userId) {
      await this.db.query(`UPDATE public."user" SET "emailDigestOff" = true WHERE id = $1`, [userId]).catch(() => undefined);
    }
    const message = userId
      ? 'Umejiondoa kwenye muhtasari wa barua pepe wa KenteXa. Unaweza kurudi wakati wowote kwenye mipangilio.'
      : 'Kiungo hiki si sahihi au kimeisha.';
    res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<body style="font-family:Arial,sans-serif;padding:24px;color:#0f1419;"><p>${message}</p></body>`);
  }
}
