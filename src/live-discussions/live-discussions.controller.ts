import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Request, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { LiveDiscussionsService } from './live-discussions.service';
import type { CreateLiveInput } from './live-discussions.service';

/**
 * Live Discussions. Public reads (guests too). Creating, changing status and locking are for
 * admins and managers in this first version; moderator roles can be added later.
 */
@Controller('live-discussions')
export class LiveDiscussionsController {
  constructor(private readonly live: LiveDiscussionsService) {}

  @Get('categories')
  categories() {
    return this.live.categories();
  }

  @Get()
  list(@Query('status') status?: string, @Query('category') category?: string,
    @Query('cursor') cursor?: string, @Query('limit') limit?: string) {
    return this.live.list({ status, category, cursor: cursor ? Number(cursor) : undefined, limit: limit ? Number(limit) : undefined });
  }

  @Get(':id')
  get(@Param('id', ParseIntPipe) id: number) {
    return this.live.get(id);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':id/details')
  updateDetails(@Param('id', ParseIntPipe) id: number, @Body() body: Record<string, unknown>, @Request() req: any) {
    return this.live.updateDetails(id, body || {}, req.user.id, req.user.role === UserRole.ADMIN);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Post()
  create(@Body() body: CreateLiveInput, @Request() req: any) {
    return this.live.create(body, req.user.id);
  }

  /** Creators start a discussion on their own post (eligibility checked in the service). */
  @UseGuards(JwtAuthGuard)
  @Post('creator')
  createAsCreator(@Body() body: CreateLiveInput, @Request() req: any) {
    return this.live.createAsCreator(body, req.user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Get('creators/search')
  findCreatorAccounts(@Query('q') q?: string) {
    return this.live.findUsersForApproval(q);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Post('creators/:userId/approve')
  approveCreator(@Param('userId', ParseIntPipe) userId: number, @Request() req: any) {
    return this.live.setCreatorApproval(userId, true, req.user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Delete('creators/:userId/approve')
  revokeCreator(@Param('userId', ParseIntPipe) userId: number, @Request() req: any) {
    return this.live.setCreatorApproval(userId, false, req.user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Patch(':id/status')
  status(@Param('id', ParseIntPipe) id: number, @Body() body: { status: unknown }, @Request() req: any) {
    return this.live.setStatus(id, body?.status, req.user.id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Patch(':id/lock')
  lock(@Param('id', ParseIntPipe) id: number, @Body() body: { locked: boolean }, @Request() req: any) {
    return this.live.setLock(id, body?.locked === true, req.user.id);
  }
}
