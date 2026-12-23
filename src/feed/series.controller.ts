import { Body, Controller, Delete, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Put, Query, Request, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { SeriesService } from './series.service';
import { SERIES_TEXT, seriesIdFromRef } from './series-rules';

/**
 * Mfululizo (Topic Series, issue #410, owner approved 2026-11-17). Public reads (guests too) show
 * published series and public episodes only; follow needs sign-in; management is admin only
 * (creators later, behind a permission). Named routes come before ':ref'.
 */
@Controller('series')
export class SeriesController {
  constructor(private readonly series: SeriesService) {}

  @UseGuards(OptionalJwtAuthGuard)
  @Get()
  list(@Query('topic') topic?: string, @Query('communityId') communityId?: string, @Query('limit') limit?: string, @Request() req?: any, @Query('profileId') profileId?: string) {
    return this.series.list({ topic, communityId: communityId ? Number(communityId) : undefined, limit: limit ? Number(limit) : undefined,
      profileId: profileId ? Number(profileId) : undefined }, { id: req?.user?.id ?? null });
  }

  /** The series a post belongs to (the bar on the post page). */
  @Get('for-post/:postId')
  forPost(@Param('postId', ParseIntPipe) postId: number) {
    return this.series.forPost(postId);
  }

  // ── Creators (phase 5): their own series only; the service checks ownership on every call ──
  @UseGuards(JwtAuthGuard)
  @Get('my/status')
  myStatus(@Request() req: any) {
    return this.series.creatorStatus(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('my/all')
  myList(@Request() req: any) {
    return this.series.mine(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('my/posts')
  myPosts(@Request() req: any) {
    return this.series.myPosts(req.user.id);
  }

  @UseGuards(JwtAuthGuard)
  @Get('my/:id/sales')
  mySales(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.series.sales(req.user, id);
  }

  /** Link (productId) or unlink (null) one of the creator's digital products; freeCount = episodes that stay open. */
  @UseGuards(JwtAuthGuard)
  @Put('my/:id/access')
  myAccess(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.series.setAccess(req.user, id, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get('my/:id')
  myGet(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.series.get(id, { id: req.user.id, isAdmin: false });
  }

  @UseGuards(JwtAuthGuard)
  @Post('my')
  myCreate(@Body() body: any, @Request() req: any) {
    return this.series.create(req.user.id, body, true);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('my/:id')
  myUpdate(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.series.update(req.user.id, id, body, true);
  }

  @UseGuards(JwtAuthGuard)
  @Post('my/:id/episodes')
  myAdd(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.series.addEpisode(req.user.id, id, body, true);
  }

  @UseGuards(JwtAuthGuard)
  @Put('my/:id/episodes/order')
  myReorder(@Param('id', ParseIntPipe) id: number, @Body('postIds') postIds: unknown, @Request() req: any) {
    return this.series.reorder(req.user.id, id, postIds, true);
  }

  @UseGuards(JwtAuthGuard)
  @Delete('my/:id/episodes/:postId')
  myRemove(@Param('id', ParseIntPipe) id: number, @Param('postId', ParseIntPipe) postId: number, @Request() req: any) {
    return this.series.removeEpisode(req.user.id, id, postId, true);
  }

  // ── Admin ──
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/email-subscribers')
  adminEmailSubscribers(@Query('search') search?: string, @Query('status') status?: string, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.series.adminEmailSubscribers({ search, status, page: Number(page) || 1, limit: Number(limit) || 50 });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/all')
  adminList() {
    return this.series.adminList();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/:id')
  adminGet(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.series.get(id, { id: req.user.id, isAdmin: true });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post()
  create(@Body() body: any, @Request() req: any) {
    return this.series.create(req.user.id, body);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.series.update(req.user.id, id, body);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/episodes')
  addEpisode(@Param('id', ParseIntPipe) id: number, @Body() body: any, @Request() req: any) {
    return this.series.addEpisode(req.user.id, id, body);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Put(':id/episodes/order')
  reorder(@Param('id', ParseIntPipe) id: number, @Body('postIds') postIds: unknown, @Request() req: any) {
    return this.series.reorder(req.user.id, id, postIds);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Delete(':id/episodes/:postId')
  removeEpisode(@Param('id', ParseIntPipe) id: number, @Param('postId', ParseIntPipe) postId: number, @Request() req: any) {
    return this.series.removeEpisode(req.user.id, id, postId);
  }

  // ── Signed-in people ──
  @UseGuards(JwtAuthGuard)
  @Post(':id/follow')
  follow(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.series.follow(req.user.id, id, true);
  }

  @UseGuards(JwtAuthGuard)
  @Delete(':id/follow')
  unfollow(@Param('id', ParseIntPipe) id: number, @Request() req: any) {
    return this.series.follow(req.user.id, id, false);
  }


  /** Public email-only opt-in for updates to new episodes; no account is required. */
  @Post(':id/email-subscriptions')
  subscribeByEmail(@Param('id', ParseIntPipe) id: number, @Body() body: any) {
    return this.series.subscribeByEmail(id, body?.email, body?.episodePostId);
  }

  @Get('email-subscriptions/unsubscribe')
  async unsubscribeEmail(@Query('token') token: string, @Res() res: Response) {
    const safeToken = String(token || '').replace(/[&<>"']/g, '');
    return res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:Arial,sans-serif;padding:24px;color:#0f1419"><h2>Unataka kujiondoa?</h2><p>Thibitisha ili usipokee tena taarifa za sehemu mpya za mfululizo huu.</p><form method="post" action="/series/email-subscriptions/unsubscribe"><input type="hidden" name="token" value="${safeToken}"><button type="submit" style="border:0;border-radius:22px;padding:12px 18px;background:#0f1419;color:#fff;font-weight:700">Thibitisha kujiondoa</button></form></body>`);
  }

  @Post('email-subscriptions/unsubscribe')
  async oneClickUnsubscribeEmail(@Query('token') token: string, @Body() body: any, @Res() res: Response) {
    const ok = await this.series.unsubscribeByEmailToken(token || body?.token);
    return res.status(ok ? 200 : 400).send(ok ? 'Unsubscribed' : 'Invalid or expired unsubscribe token');
  }

  /** One published series (guests too): /series/12 or /series/12-business-conversations. */
  @UseGuards(OptionalJwtAuthGuard)
  @Get(':ref')
  get(@Param('ref') ref: string, @Request() req?: any) {
    const id = seriesIdFromRef(ref);
    if (!id) throw new NotFoundException(SERIES_TEXT.missing);
    return this.series.get(id, { id: req?.user?.id ?? null, isAdmin: false });
  }
}
