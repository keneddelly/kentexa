/**
 * ServicesController
 * Place at: src/services/services.controller.ts
 */
import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Put,
  Param,
  Body,
  Query,
  Request,
  Optional,
  UseGuards,
  ParseIntPipe,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { ListingStatsService } from '../listing-stats/listing-stats.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import type { RoleContext } from '../role-context/role-context.types';
import { ServicesService } from './services.service';
import { JobStatus } from './entities/job-request.entity';
import { CreateServiceAdDto } from './dto/create-service-ad.dto';
import { UpdateServiceAdDto } from './dto/update-service-ad.dto';
import { AiListingDescriptionService } from '../ai/ai-listing-description.service';
import { GenerateDescriptionDto } from '../ai/dto/generate-description.dto';
import { VerificationService } from '../identity/verification.service';
import { Feature } from '../identity/verification.constants';
import { assertServicePosterIdSent, waitingForPosterId } from './service-ad-visibility';

@Controller('services')
export class ServicesController {
  constructor(
    private readonly svc: ServicesService,
    private readonly aiDescription: AiListingDescriptionService,
    private readonly verification: VerificationService,
    @Optional() private readonly listingStats?: ListingStatsService,
  ) {}

  // Reads the provider's already-uploaded photo(s) + typed title and
  // writes a grounded description — same shared service the product and
  // classified posting forms use. Suggestion-only: never creates/updates
  // an ad on its own.
  @UseGuards(JwtAuthGuard)
  @Post('ai/generate-description')
  generateDescription(@Body() dto: GenerateDescriptionDto) {
    return this.aiDescription.generate(dto);
  }

  @Get('search')
  search(@Query('q') q: string) {
    if (!q) return [];
    return this.svc.search(q);
  }

  // ── Public browse ─────────────────────────────────────────────────────────
  @Get()
  browse(
    @Query('category') category?: string,
    @Query('city') city?: string,
    @Query('q') q?: string,
    @Query('available') available?: string,
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    return this.svc.browse({
      category,
      city,
      q,
      available: available === 'true',
      limit: limit ? Number(limit) : 20,
      offset: offset ? Number(offset) : 0,
    });
  }

  @Get('featured')
  getFeatured(@Query('limit') limit?: string) {
    return this.svc.getFeatured(limit ? Number(limit) : 8);
  }

  @Get('category/:category')
  getByCategory(
    @Param('category') category: string,
    @Query('limit') limit?: string,
  ) {
    return this.svc.getByCategory(category, limit ? Number(limit) : 12);
  }

  @Get(':id')
  async getById(@Param('id', ParseIntPipe) id: number, @Request() req) {
    const ad = await this.svc.getById(id);
    this.listingStats?.recordView('service', id, req);
    return ad;
  }

  // Public — backs the Services section on a CommerceProfile page.
  // Deprecated (B6D-P0): scopes only by raw human owner, mixing Personal +
  // every Business the same account runs. Kept unchanged for any
  // undocumented caller; CommerceProfile.js now calls for-profile/ below.
  @Get('provider/:providerId')
  getByProvider(@Param('providerId', ParseIntPipe) providerId: number) {
    return this.svc.findByProvider(providerId);
  }

  // Public — Services scoped to the EXACT CommerceProfile being viewed
  // (B6D-P0). Resolves internally to that Business's businessId-tagged
  // ads (if the profile is Business-type) or that profile's own
  // commerceProfileId-tagged ads otherwise — never a raw owner-id scope.
  @Get('for-profile/:commerceProfileId')
  getForProfile(@Param('commerceProfileId', ParseIntPipe) commerceProfileId: number) {
    return this.svc.findForCommerceProfile(commerceProfileId);
  }

  // ── Provider: manage own ads ──────────────────────────────────────────────
  // 2026-08-28 identity-verification architecture audit: posting a service
  // ad is how someone becomes an operational Service Provider on Kentexa —
  // this had zero identity check, same gap as classified/product/seller/
  // super-agent/transporter entry points already gated elsewhere.
  @Post()
  @UseGuards(JwtAuthGuard)
  async createAd(@Request() req, @Body() dto: CreateServiceAdDto) {
    await this.verification.requireFeature(req.user.id, Feature.CREATE_SERVICE);
    // Decision S1 (owner 2026-10-13): the ID must be sent; while it is not
    // verified the ad stays hidden from customers (service-ad-visibility.ts)
    // and is not auto-shared as a Moment.
    const idStatus = await assertServicePosterIdSent(this.verification, req.user.id);
    const ad = await this.svc.createAd(req.user, dto, { shareAsMoment: idStatus === 'verified' });
    return { ...ad, waitingForId: waitingForPosterId(ad, idStatus) };
  }

  // B6C — Business-attributed ad creation. Requires the caller's currently
  // ACTIVE role to genuinely be SERVICE_PROVIDER (server-resolved via
  // RoleContextGuard, never client-asserted) and that role's ServiceProvider
  // to be Business-bound — createBusinessServiceAd() itself enforces both
  // and derives businessId server-side; a client-supplied businessId in
  // the body is never trusted (same DTO as the personal path, which has no
  // businessId field at all).
  @Post('business')
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  async createBusinessAd(
    @Request() req,
    @Body() dto: CreateServiceAdDto,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    await this.verification.requireFeature(req.user.id, Feature.CREATE_SERVICE);
    const idStatus = await assertServicePosterIdSent(this.verification, req.user.id);
    const ad = await this.svc.createBusinessServiceAdForRoleContext(
      req.user.id,
      roleContext.accountRoleId,
      dto,
    );
    return { ...ad, waitingForId: waitingForPosterId(ad, idStatus) };
  }

  @Get('my/ads')
  @UseGuards(JwtAuthGuard)
  async getMyAds(
    @Request() req,
    @Query('commerceProfileId') commerceProfileId?: string,
    @Query('businessId') businessId?: string,
  ) {
    const [ads, identity] = await Promise.all([
      this.svc.getMyAds(
        req.user.id,
        commerceProfileId ? Number(commerceProfileId) : undefined,
        businessId ? Number(businessId) : undefined,
      ),
      this.verification.getIdentityProfile(req.user.id),
    ]);
    // waitingForId: hidden from customers until the poster's ID is verified.
    return ads.map((ad) => ({ ...ad, waitingForId: waitingForPosterId(ad, identity?.status) }));
  }

  @Patch('my/ads/:id')
  @UseGuards(JwtAuthGuard)
  updateAd(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateServiceAdDto,
  ) {
    return this.svc.updateAd(req.user.id, id, dto);
  }

  @Put('my/ads/:id/sale')
  @UseGuards(JwtAuthGuard)
  setSale(@Request() req, @Param('id', ParseIntPipe) id: number, @Body() body: { salePrice: number; saleEndsAt?: string | null }) {
    return this.svc.setSale(req.user.id, id, body);
  }

  @Delete('my/ads/:id/sale')
  @UseGuards(JwtAuthGuard)
  endSale(@Request() req, @Param('id', ParseIntPipe) id: number) {
    return this.svc.endSale(req.user.id, id);
  }

  @Delete('my/ads/:id')
  @UseGuards(JwtAuthGuard)
  deleteAd(@Request() req, @Param('id', ParseIntPipe) id: number) {
    return this.svc.deleteAd(req.user.id, id);
  }

  // ── Job Requests ──────────────────────────────────────────────────────────
  @Post('jobs/request')
  @UseGuards(JwtAuthGuard)
  requestJob(@Request() req, @Body() dto: any) {
    return this.svc.createJobRequest(req.user, dto);
  }

  @Get('my/jobs')
  @UseGuards(JwtAuthGuard)
  getMyJobs(@Request() req, @Query('status') status?: string) {
    return this.svc.getMyJobs(req.user.id, status);
  }

  @Get('my/requests')
  @UseGuards(JwtAuthGuard)
  getMyRequests(@Request() req) {
    return this.svc.getMyRequests(req.user.id);
  }

  @Patch('jobs/:id/respond')
  @UseGuards(JwtAuthGuard)
  respondToJob(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Body()
    dto: { accept: boolean; agreedPrice?: number; providerNote?: string },
  ) {
    return this.svc.respondToJob(req.user.id, id, dto);
  }

  @Patch('jobs/:id/status')
  @UseGuards(JwtAuthGuard)
  updateStatus(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: { status: JobStatus; note?: string },
  ) {
    return this.svc.updateJobStatus(req.user.id, id, dto.status, dto.note);
  }

  @Post('jobs/:id/review')
  @UseGuards(JwtAuthGuard)
  reviewJob(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: { rating: number; review: string },
  ) {
    return this.svc.reviewJob(req.user.id, id, dto.rating, dto.review);
  }

  // ── Admin ──────────────────────────────────────────────────────────────────
  // Nothing in the admin panel showed service ads at all before this —
  // browse()/search() above only ever return status='active' ads, and there
  // was no endpoint that returned every ad regardless of status.
  @Get('admin/all')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  findAllAdmin() {
    return this.svc.findAllAdmin();
  }

  @Patch('admin/:id/status')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  setStatusAdmin(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: { status: 'active' | 'paused' | 'inactive' },
  ) {
    return this.svc.setStatusAdmin(id, dto.status as any);
  }
}
