import { BadRequestException, Body, Controller, Delete, Get, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { GuideService } from './guide.service';
import { SellerScopeService } from '../business/seller-scope.service';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import type { RoleContext } from '../role-context/role-context.types';

@Controller('guide')
@UseGuards(JwtAuthGuard)
export class GuideController {
  constructor(private readonly guide: GuideService, private readonly sellerScope: SellerScopeService) {}

  /** Read-only product listing coaching for the currently active seller/business context. */
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('products/coaching')
  async getProductCoaching(
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Query('productId') productId?: string,
  ) {
    const sellerId = await this.sellerScope.resolveAny(
      req.user,
      ['canManageProducts', 'canOperatePOS'],
    );
    const scope = await this.sellerScope.resolveScope(sellerId, req.user, roleContext);
    const parsedProductId = productId === undefined ? undefined : Number(productId);
    if (parsedProductId !== undefined && (!Number.isInteger(parsedProductId) || parsedProductId <= 0)) {
      throw new BadRequestException('INVALID_PRODUCT_ID');
    }
    return this.guide.getProductCoaching(sellerId, scope, parsedProductId);
  }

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
