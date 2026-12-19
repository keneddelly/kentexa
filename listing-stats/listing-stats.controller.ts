import { BadRequestException, Controller, Get, Param, ParseIntPipe, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { ListingStatsService } from './listing-stats.service';
import { ListingType } from './listing-stats.entities';

const parseType = (raw: string): ListingType => {
  if (raw === 'classified' || raw === 'service') return raw;
  throw new BadRequestException('type must be classified or service');
};
const parseDays = (raw?: string): number => {
  const n = Number(raw ?? 30);
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : 30;
};

@Controller('listing-stats')
export class ListingStatsController {
  constructor(private readonly stats: ListingStatsService) {}

  /** Public, no login: the all-time number of views of one classified or service (a count only, no people). */
  @Get(':type/:id/views')
  publicViews(@Param('type') type: string, @Param('id', ParseIntPipe) id: number) {
    return this.stats.publicViews(parseType(type), id);
  }

  // Declared first so ':type/:id' does not swallow it.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/overview')
  overview(@Query('days') days?: string) {
    return this.stats.overview(parseDays(days));
  }

  @UseGuards(JwtAuthGuard)
  @Get('mine')
  mine(@Request() req, @Query('type') type?: string, @Query('days') days?: string) {
    return this.stats.mine(req.user.id, parseType(type ?? 'classified'), parseDays(days));
  }

  @UseGuards(JwtAuthGuard)
  @Get(':type/:id')
  detail(
    @Request() req,
    @Param('type') type: string,
    @Param('id', ParseIntPipe) id: number,
    @Query('days') days?: string,
  ) {
    return this.stats.detail(req.user, parseType(type), id, parseDays(days));
  }
}
