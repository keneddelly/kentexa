import {
  Controller,
  Get,
  Patch,
  Post,
  Delete,
  Param,
  Query,
  Body,
  UseGuards,
  Request,
  ParseIntPipe,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { JwtAuthGuard } from '../auth/auth.guard';
import { OptionalJwtAuthGuard } from '../auth/optional-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { CommerceProfilesService } from './commerce-profiles.service';
import { BehaviourService } from '../behaviour/behaviour.service';
import { CommerceProfilesBackfillService } from './commerce-profiles-backfill.service';
import { CommerceProfileScopeService } from './commerce-profile-scope.service';
import { TeamInvitationsService } from '../team-invitations/team-invitations.service';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import type { RoleContext } from '../role-context/role-context.types';

@Controller('profiles')
export class CommerceProfilesController {
  constructor(
    private service: CommerceProfilesService,
    private backfill: CommerceProfilesBackfillService,
    private scope: CommerceProfileScopeService,
    private behaviour: BehaviourService,
    private invitations: TeamInvitationsService,
  ) {}

  // Public — the future `/@username` route resolves through this.
  @Get('username/:username')
  @UseGuards(OptionalJwtAuthGuard)
  async getByUsername(@Request() req, @Param('username') username: string) {
    const profile = await this.service.findByUsername(username);
    // A hidden profile (training office) answers like an unknown username.
    return profile && (await this.service.canSeeHidden(profile, req.user)) ? profile : null;
  }

  // Public — People/Businesses results for unified search. Must be
  // declared before ':id' below (route-ordering), same as the other
  // static-prefix routes on this controller.
  @Get('search')
  async search(@Request() req, @Query('q') q: string) {
    const results = await this.service.search(q);
    this.behaviour.recordSearch(req, q, results.length, 'profile');
    return results;
  }

  // Public — every profile a given account owns. Used today by
  // CommerceProfile.js to resolve the correct brand per tab (business
  // profile for the default view, transport profile for the Routes tab,
  // etc.) without guessing from role state. Also the seed for the future
  // "Also on Kentexa" cross-links between a person's profiles.
  @Get('for-user/:userId')
  @UseGuards(OptionalJwtAuthGuard)
  async getForUser(@Request() req, @Param('userId', ParseIntPipe) userId: number) {
    const profiles = await this.service.findForUser(userId);
    const visible = await Promise.all(profiles.map((p) => this.service.canSeeHidden(p, req.user)));
    return profiles.filter((_p, i) => visible[i]);
  }

  // Every profile the caller can ACT AS — owned, plus any they're an
  // active team member of. Backs the profile switcher (Stage 2): a hub's
  // staff needs to see and switch into that hub even without owning it.
  @Get('mine')
  @UseGuards(JwtAuthGuard)
  getMine(@Request() req) {
    return this.service.findAccessibleForUser(req.user.id);
  }

  // Home feed "Wafuate" (owner 2026-10-26): identities to follow, every kind.
  @Get('suggestions')
  @UseGuards(OptionalJwtAuthGuard)
  async followSuggestions(@Request() req, @Query('city') city?: string, @Query('limit') limit?: string) {
    const interest = await this.behaviour.interestFor(req.user?.id);
    return this.service.getFollowSuggestions(req.user?.id, city, Number(limit) || 6, interest);
  }

  @Get('onboarding/suggestions')
  @UseGuards(JwtAuthGuard)
  onboardingSuggestions(@Request() req, @Query('city') city?: string) {
    return this.service.getOnboardingSuggestions(req.user.id, city);
  }

  // Owner 2026-11-02: Home's "Biashara" tab lists every business on KenteXa (public ones:
  // active, not hidden). Declared before ':id'.
  @Get('directory/businesses')
  businessDirectory(@Query('limit') limit?: string, @Query('offset') offset?: string, @Query('type') type?: string, @Query('sort') sort?: string) {
    // Feed trays (owner 2026-11-16): also offices (hub), agents, service providers and transporters.
    return this.service.businessDirectory(Number(limit) || 40, Number(offset) || 0, type, sort === 'newest' ? 'newest' : 'top');
  }

  // Owner 2026-12-07: people on KenteXa, shown on Gundua next to the businesses so people can
  // follow each other. Random order each request; only public personal profiles.
  @Get('directory/people')
  @UseGuards(OptionalJwtAuthGuard)
  async peopleDirectory(@Request() req, @Query('limit') limit?: string) {
    const interest = await this.behaviour.interestFor(req.user?.id);
    return this.service.peopleDirectory(Number(limit) || 12, interest);
  }

  @Get(':id')
  @UseGuards(OptionalJwtAuthGuard)
  async getById(@Request() req, @Param('id', ParseIntPipe) id: number) {
    const profile = await this.service.findById(id);
    // A hidden profile (training office) answers like an unknown profile.
    if (!(await this.service.canSeeHidden(profile, req.user))) throw new NotFoundException('Commerce profile not found');
    this.behaviour.recordView(req, 'profile', id);
    const [isFollowing, isFollowedBy, followersCount, followingCount] = await Promise.all([
      this.service.isFollowing(req.user?.id, id),
      this.service.isFollowedBy(id, req.user?.id),
      this.service.getCanonicalFollowersCount(id),
      this.service.getFollowingCount(id),
    ]);
    return { ...profile, followersCount, followingCount, followingScope: 'account', isFollowing, isFollowedBy };
  }

  @Get(':id/followers')
  @UseGuards(OptionalJwtAuthGuard)
  followers(@Request() req, @Param('id', ParseIntPipe) id: number, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.service.getConnections(id, 'followers', req.user?.id, Number(page), Number(limit));
  }

  @Get(':id/following')
  @UseGuards(OptionalJwtAuthGuard)
  following(@Request() req, @Param('id', ParseIntPipe) id: number, @Query('page') page?: string, @Query('limit') limit?: string) {
    return this.service.getConnections(id, 'following', req.user?.id, Number(page), Number(limit));
  }

  // Reviews scoped to THIS profile — never account-wide. Public: reviews
  // are part of a business's public reputation, same as its follower count.
  @Get(':id/reviews')
  getReviews(@Param('id', ParseIntPipe) id: number) {
    return this.service.getReviews(id);
  }

  // Follows/unfollows THIS SPECIFIC profile — never the owning account.
  // A buyer can follow Bishoo Intelligence Systems without following
  // Kened personally, and vice versa; each profile's followersCount is
  // its own independent number.
  @Post(':id/follow')
  @UseGuards(JwtAuthGuard)
  toggleFollow(@Request() req, @Param('id', ParseIntPipe) id: number) {
    return this.service.toggleFollow(req.user.id, id);
  }

  // Security closure pass: the admin bypass previously read req.user.role
  // directly (a raw literal-string comparison against a legacy,
  // last-writer-wins field) instead of the caller's current active role,
  // meaning an admin currently operating as e.g. seller could still trip
  // it purely because the stale `role` column happened to say 'admin'.
  // Now resolved from RoleContext, same as every other operational gate
  // in this pass.
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  async update(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Body()
    dto: {
      displayName?: string;
      username?: string;
      photoUrl?: string;
      coverImage?: string;
      bio?: string;
      location?: string;
    },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    const profile = await this.service.findById(id);
    // Ownership only for now — CommerceProfileMember-based delegation
    // (staff editing a profile's public info) is a natural extension of
    // this check once that flow has a UI, same shape as
    // SellerScopeService.resolve() already used elsewhere.
    const isAdmin = roleContext?.roleType === AccountRoleType.ADMIN;
    if (profile.ownerId !== req.user.id && !isAdmin) {
      throw new ForbiddenException('You do not manage this profile');
    }
    return this.service.updatePublicFields(id, dto);
  }

  // Platform identity: @kentexa stays reserved from ordinary username edits.
  // Only an active Admin may assign it to the one official profile.
  @Post(':id/assign-official-kentexa')
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  async assignOfficialKentexa(
    @Param('id', ParseIntPipe) id: number,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    if (roleContext?.roleType !== AccountRoleType.ADMIN) {
      throw new ForbiddenException('Admin role required');
    }
    return this.service.assignOfficialKentexaHandle(id);
  }

  @Get('official/kentexa')
  @UseGuards(OptionalJwtAuthGuard)
  async getOfficialKentexa(@Request() req) {
    const profile = await this.service.getOfficialKentexaProfile();
    if (!profile) return null;
    const [isFollowing, followersCount] = await Promise.all([
      this.service.isFollowing(req.user?.id, profile.id),
      this.service.getCanonicalFollowersCount(profile.id),
    ]);
    return { ...profile, isOfficialPlatformProfile: true, isFollowing, followersCount };
  }

  // ── Team management ────────────────────────────────────────────────────
  // Direct generalization of /seller/team/* (src/seller/seller.controller.ts)
  // — same shape, scoped to any profile id instead of always resolving the
  // caller's own seller business. Every action requires 'canManageTeam' for
  // THIS profile specifically (ownership always satisfies it, per
  // CommerceProfileScopeService).
  @Get(':id/members')
  @UseGuards(JwtAuthGuard)
  async getMembers(@Request() req, @Param('id', ParseIntPipe) id: number) {
    await this.scope.requireAuthorized(req.user.id, id, 'canManageTeam');
    return this.service.getMembers(id);
  }

  @Post(':id/members/invite')
  @UseGuards(JwtAuthGuard)
  async inviteMember(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: { name?: string; phone: string; role: string; permissions: Record<string, boolean> },
  ) {
    await this.scope.requireAuthorized(req.user.id, id, 'canManageTeam');
    // Owner approved 2026-11-03: an invitation the person accepts, never an instant add.
    return this.invitations.create(id, req.user, dto);
  }

  @Get(':id/members/invitations')
  @UseGuards(JwtAuthGuard)
  async memberInvitations(@Request() req, @Param('id', ParseIntPipe) id: number) {
    await this.scope.requireAuthorized(req.user.id, id, 'canManageTeam');
    return this.invitations.forProfile(id);
  }

  @Delete(':id/members/invitations/:invitationId')
  @UseGuards(JwtAuthGuard)
  async cancelInvitation(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Param('invitationId', ParseIntPipe) invitationId: number,
  ) {
    await this.scope.requireAuthorized(req.user.id, id, 'canManageTeam');
    return this.invitations.cancel(id, invitationId);
  }

  @Patch(':id/members/:memberId')
  @UseGuards(JwtAuthGuard)
  async updateMember(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Param('memberId', ParseIntPipe) memberId: number,
    @Body() dto: { role?: string; permissions?: Record<string, boolean>; isActive?: boolean },
  ) {
    await this.scope.requireAuthorized(req.user.id, id, 'canManageTeam');
    return this.service.updateMember(id, memberId, dto);
  }

  @Delete(':id/members/:memberId')
  @UseGuards(JwtAuthGuard)
  async removeMember(
    @Request() req,
    @Param('id', ParseIntPipe) id: number,
    @Param('memberId', ParseIntPipe) memberId: number,
  ) {
    await this.scope.requireAuthorized(req.user.id, id, 'canManageTeam');
    await this.service.removeMember(id, memberId);
    return { success: true };
  }

  // Admin-only, one-time (idempotent — safe to re-run): creates the
  // CommerceProfile rows this system needs for every existing User and
  // every existing approved Seller/Transport/Agent/SuperAgent record that
  // predates this feature. New records create their own profile going
  // forward (wired into each module's apply/register/approve flow); this
  // endpoint only ever needs to catch up the pre-existing data once.
  @Post('admin/backfill')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  runBackfill() {
    return this.backfill.run();
  }
}
