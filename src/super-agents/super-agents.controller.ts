import {
  Controller,
  BadRequestException,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  UseGuards,
  Request,
  Query,
  ParseIntPipe,
  Header,
  UseInterceptors,
  Optional,
} from '@nestjs/common';
import { PartnerInvitationsService } from '../partner-invitations/partner-invitations.service';
import { PartnerInvitationRole } from '../partner-invitations/partner-invitation.entity';
import { ParcelReferenceInterceptor } from '../shipments/parcel-reference.interceptor';
import { AgentsService } from '../agents/agents.service';
import { SuperAgentsService } from './super-agents.service';
import { JwtAuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { UserRole } from '../users/entities/user.entity';
import { ParcelStatus } from './entities/parcel.entity';
import { VerificationService } from '../identity/verification.service';
import { Feature } from '../identity/verification.constants';
import { RoleContextGuard } from '../role-context/role-context.guard';
import { ActiveRoleGuard } from '../role-context/active-role.guard';
import { RequireActiveRole } from '../role-context/require-active-role.decorator';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { CurrentRoleContext } from '../role-context/current-role-context.decorator';
import type { RoleContext } from '../role-context/role-context.types';
import { SellerScopeService } from '../business/seller-scope.service';

// Gate 3: every ':trackingNumber' route below accepts the customer's number
// (the Shipment's) as well as the Parcel's own, and re-projects the Shipment
// after a successful change. See ParcelReferenceInterceptor.
@UseInterceptors(ParcelReferenceInterceptor)
@Controller('super-agents')
export class SuperAgentsController {
  constructor(
    private service: SuperAgentsService,
    private agentsService: AgentsService,
    private verification: VerificationService,
    private sellerScope: SellerScopeService,
    @Optional() private partnerInvitations?: PartnerInvitationsService,
  ) {}

  // ── Public ────────────────────────────────────────────────────────────────

  // Public parcel tracking — KTX-XXX-XXX format (Super Agent parcels)
  @Get('track/:trackingNumber')
  trackParcel(@Param('trackingNumber') trackingNumber: string) {
    return this.service.trackParcel(trackingNumber);
  }

  // Van Pilot Readiness security hardening: sequential order IDs are not
  // public tracking credentials. Public recipients use the parcel tracking
  // reference instead; authenticated order views remain separate.
  // Get all Tanzania cities
  @Get('cities')
  getCities() {
    return this.service.getCities();
  }

  // Estimate shipping fee at product-posting time (seller doesn't know buyer's city yet)
  @Get('estimate-shipping')
  estimateShipping(
    @Query('originCity') originCity: string,
    @Query('weightKg') weightKg: string,
  ) {
    return this.service.estimateShippingFromOrigin(
      originCity,
      Number(weightKg) || 1,
    );
  }

  // Calculate shipping cost
  @Get('calculate-shipping')
  calculateShipping(
    @Query('origin') origin: string,
    @Query('destination') destination: string,
    @Query('weight') weight: string,
  ) {
    return this.service.calculateShipping(
      origin,
      destination,
      Number(weight) || 1,
    );
  }

  // The calling office's OWN shipping rates (the Bei tab and Settings). The :city is kept
  // so existing screens keep working, but it is ignored: no response ever holds another
  // office's exact price (owner 2026-10-22; market comparison is GET me/route-range).
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Get('rates/:city')
  getShippingRates(@Request() req) {
    return this.service.getMyShippingRates(req.user);
  }

  // ── Authenticated ─────────────────────────────────────────────────────────

  // Apply to open a Super Agent office. It waits for admin approval (ID verified first).
  @UseGuards(JwtAuthGuard)
  @Post('apply')
  async apply(@Request() req, @Body() dto: any) {
    const saved: any = await this.service.apply(req.user, dto);
    // A partner invitation this user accepted becomes "joined". The office itself stays
    // pending for normal admin approval; never blocks the application.
    await this.partnerInvitations
      ?.onApplicationSubmitted(req.user.id, PartnerInvitationRole.SUPER_AGENT, saved?.id)
      .catch(() => 0);
    return saved;
  }

  // Get my super agent profile
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('my-profile')
  async getMyProfile(@Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    const profile: any = await this.service.getMyProfile(req.user, roleContext);
    const hubLocationComplete = Boolean(profile.locationProviderKey && profile.locationProviderPlaceId && profile.latitude != null && profile.longitude != null);
    return {
      ...profile,
      // "Weka mahali pa ofisi": does this office have a map point, set by GPS?
      ...(await this.service.getOfficePointStatus(profile.id)),
      hubLocationComplete,
      hubLocationPrompt: hubLocationComplete ? null : {
        required: true,
        title: 'Weka eneo halisi la kituo chako',
        message: 'Tafuta mtaa, eneo au landmark ya kituo chako. Mkoa pekee hautoshi kwa pickup, delivery na Van routing.',
      },
    };
  }

  @UseGuards(JwtAuthGuard)
  @Patch('my-profile')
  updateMyProfile(@Request() req, @Body() dto: any) {
    return this.service.updateMyProfile(req.user, dto);
  }

  // "📍 Weka mahali pa ofisi": the office's exact map point from the phone's
  // GPS (same rules as the agent base point). The office's own point only.
  @UseGuards(JwtAuthGuard)
  @Patch('my-profile/office-point')
  setMyOfficePoint(@Request() req, @Body() dto: any) {
    return this.service.setMyOfficePoint(req.user, dto);
  }

  // Set this hub's canonical location from a Kentexa Location Intelligence
  // selection. The server re-resolves the reference; client coordinates/names
  // are never accepted as authority.
  @UseGuards(JwtAuthGuard)
  @Patch('my-profile/location')
  updateMyHubLocation(@Request() req, @Body() dto: any) {
    return this.service.updateMyHubLocation(req.user, dto);
  }

  // Referral program (Phase 4) — own code, balance, and referral history
  @UseGuards(JwtAuthGuard)
  @Get('my-referrals')
  async myReferrals(@Request() req) {
    const agent = await this.service.getMyProfile(req.user);
    const referrals = await this.verification.getMyReferrals(agent.id);
    return {
      referralCode: agent.referralCode,
      freeOrdersGranted: agent.freeOrdersGranted,
      freeOrdersUsed: agent.freeOrdersUsed,
      referrals,
    };
  }

  // ── Public: hub info for viewing any super agent's profile ───────────────
  @Get('public/:userId')
  getPublicProfile(@Param('userId', ParseIntPipe) userId: number) {
    return this.service.findPublicByUserId(userId);
  }

  // Other active Super Agent hubs in a city — lets a dispatching Super
  // Agent pick who should receive a bus/courier parcel at the destination,
  // instead of only relying on auto-assignment by city. Genuinely
  // operational dispatch tooling, not a general-purpose public lookup, so
  // it requires active super_agent context like the rest of this section.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Get('hubs/:city')
  async getHubsInCity(@Param('city') city: string, @Request() req) {
    const mine = await this.service.getMyProfile(req.user).catch(() => null);
    return this.service.findAllActiveByCity(
      decodeURIComponent(city),
      (mine as any)?.id,
      // Same kind: a training office sees training offices only.
      (mine as any)?.isTrainingOffice === true,
    );
  }

  // Super agent dashboard -- deliberately NOT hard-gated by ActiveRoleGuard:
  // it doubles as the application/status-check endpoint (returns
  // 'not_applied' with no profile at all). RoleContextGuard only resolves
  // the caller's current context (never denies on its own -- every user
  // always has at least an active buyer session); getDashboard() itself
  // withholds the real operational parcel/revenue payload unless the
  // resolved context is currently active as super_agent/admin, returning
  // just {status, activeRoleRequired: true} otherwise.
  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Get('dashboard')
  getDashboard(@Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    return this.service.getDashboard(req.user, roleContext);
  }

  // Real today/week/month/total revenue — computed from actual parcel
  // records and timestamps, not the dashboard's capped recent-parcel list.
  // Purely operational (throws for anyone without a profile at all, no
  // pending-status use case), so this one IS hard-gated.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Get('revenue')
  getRevenue(@Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    return this.service.getRevenueSummary(req.user, roleContext);
  }

  // Set shipping rates
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Post('rates')
  setRates(@Request() req, @Body() body: { rates: any[] }) {
    return this.service.setShippingRates(req.user, body.rates);
  }

  // ── Parcel operations ─────────────────────────────────────────────────────

  // ── Seller: Offline intercity order — customer paid outside KenteXa ──────
  @UseGuards(JwtAuthGuard, RoleContextGuard, RolesGuard)
  @Roles(UserRole.SUPER_AGENT, UserRole.ADMIN)
  @Post('offline-intercity')
  createOfflineIntercity(@Request() req, @Body() dto: any, @CurrentRoleContext() roleContext: RoleContext) {
    return this.service.createOfflineIntercityOrder(req.user, dto, roleContext);
  }

  // Re-open the saved walk-in receipt (read-only; print again from the desk).
  @UseGuards(JwtAuthGuard, RoleContextGuard, RolesGuard)
  @Roles(UserRole.SUPER_AGENT, UserRole.ADMIN)
  @Get('parcels/:trackingNumber/receipt')
  getParcelReceipt(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.getParcelReceipt(req.user, tn, roleContext);
  }

  // Resend the sender's payment-received SMS — never invalidates the
  // underlying payment/receipt, just retries the notification.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_AGENT, UserRole.ADMIN)
  @Post('parcels/:trackingNumber/resend-sender-sms')
  resendSenderSms(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.resendSenderSms(req.user, tn, roleContext);
  }

  // Resend the receiver's shipment-confirmed SMS.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.SUPER_AGENT, UserRole.ADMIN)
  @Post('parcels/:trackingNumber/resend-receiver-sms')
  resendReceiverSms(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.resendReceiverSms(req.user, tn, roleContext);
  }

  // Super agent dispatches parcel
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Patch('parcels/:trackingNumber/dispatch')
  dispatchParcel(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @Body() dto: any,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.dispatchParcel(req.user, tn, dto, roleContext);
  }

  // Update parcel status — ownership/direction enforced in the service
  // (origin hub owns pre-dispatch statuses, destination hub owns
  // arrival/delivery statuses).
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Patch('parcels/:trackingNumber/status')
  updateStatus(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @Body()
    dto: {
      status: ParcelStatus;
      city: string;
      note?: string;
      codBalanceCollected?: number;
    },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.updateParcelStatus(req.user, tn, dto, roleContext);
  }

  // Full parcel history for the active office; never uses the dashboard's 50-row preview.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Get('history')
  getOfficeParcelHistory(
    @Request() req,
    @Query('limit') limit: string,
    @Query('offset') offset: string,
    @Query('q') search: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.getOfficeParcelHistory(
      req.user, roleContext, Number(limit) || 50, Number(offset) || 0, search || '',
    );
  }

  // Full, paginated COD recipient-pickup queue for the active receiving office.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Get('cod-pickups')
  getCodRecipientPickupQueue(
    @Request() req,
    @Query('limit') limit: string,
    @Query('offset') offset: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.getCodRecipientPickupQueue(
      req.user, roleContext, Number(limit) || 50, Number(offset) || 0,
    );
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Post('parcels/:trackingNumber/pickup-code')
  issueRecipientPickupCode(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.issueRecipientPickupCode(req.user, tn, roleContext);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Post('parcels/:trackingNumber/confirm-pickup')
  confirmRecipientPickup(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @Body() body: { code: string; codBalanceCollected?: number },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    if (body?.codBalanceCollected !== undefined) {
      return this.service.confirmCodRecipientPickup(req.user, tn, body?.code,
        body.codBalanceCollected, roleContext);
    }
    return this.service.confirmRecipientPickup(req.user, tn, body?.code, roleContext);
  }

  // ── Local agent — last-mile delivery ────────────────────────────────────────
  // These four had NO role gate at all -- any authenticated user, including a
  // plain buyer, could list hub-arrived parcels (with buyer PII) for any city,
  // claim one for delivery, and mark it delivered, since claimParcel()/
  // updateMyDeliveryStatus() never verified the caller even has an Agent
  // profile. RequireActiveRole(AGENT) closes this: RoleContextService only
  // ever resolves an AGENT-active context when the linked Agent profile is
  // valid and belongs to this user, so an active agent context here is
  // sufficient proof a real, owned Agent profile exists.

  // Parcels that arrived at hub in this city, not yet claimed
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT, AccountRoleType.ADMIN)
  @Get('incoming-parcels')
  getIncomingParcels(@Query('city') city: string) {
    return this.service.getIncomingParcels(city);
  }

  // My claimed deliveries (out for delivery)
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT, AccountRoleType.ADMIN)
  @Get('my-deliveries')
  getMyDeliveries(@Request() req) {
    return this.service.getMyDeliveries(req.user.id);
  }

  // Claim a parcel for last-mile delivery
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT)
  @Patch('parcels/:trackingNumber/claim')
  claimParcel(@Request() req, @Param('trackingNumber') tn: string) {
    return this.service.claimParcel(req.user, tn);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Post('parcels/:trackingNumber/agent-handoff-code')
  @Header('Cache-Control', 'no-store')
  issueAgentHandoffCode(
    @Request() req, @Param('trackingNumber') tn: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.issueAgentHandoffCode(req.user, tn, roleContext);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT)
  @Post('parcels/:trackingNumber/confirm-agent-handoff')
  confirmAgentHandoff(
    @Request() req, @Param('trackingNumber') tn: string,
    @Body() body: { code: string }, @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.confirmAgentHandoff(req.user, tn, body?.code, roleContext);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT)
  @Post('parcels/:trackingNumber/recipient-delivery-code')
  issueAgentDeliveryCode(
    @Request() req, @Param('trackingNumber') tn: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.issueAgentDeliveryCode(req.user, tn, roleContext);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT)
  @Post('parcels/:trackingNumber/confirm-recipient-delivery')
  confirmAgentDelivery(
    @Request() req, @Param('trackingNumber') tn: string,
    @Body() body: { code: string }, @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.confirmAgentDelivery(req.user, tn, body?.code, roleContext);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT)
  @Post('parcels/:trackingNumber/confirm-recipient-cod-delivery')
  confirmCodAgentDelivery(
    @Request() req, @Param('trackingNumber') tn: string,
    @Body() body: { code: string; codBalanceCollected: number },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.confirmCodAgentDelivery(
      req.user, tn, body?.code, body?.codBalanceCollected, roleContext,
    );
  }

  // Mark out-for-delivery / delivered (only my claimed parcels)
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.AGENT)
  @Patch('parcels/:trackingNumber/delivery-status')
  updateMyDeliveryStatus(
    @Request() req,
    @Param('trackingNumber') tn: string,
    @Body() dto: { status: ParcelStatus; note?: string },
  ) {
    return this.service.updateMyDeliveryStatus(
      req.user,
      tn,
      dto.status,
      dto.note,
    );
  }

  // ── Bulk shipments ────────────────────────────────────────────────────────
  // All five are purely operational (each throws BadRequestException for
  // anyone without an approved SuperAgent profile already), no pending-
  // status use case, so all are hard-gated.

  // This agent's own arrived/verified parcels not yet dispatched or already
  // in another bulk shipment — the pick-list for "which orders go in this
  // consolidated shipment".
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Get('bulk-shipments/candidates')
  getBulkShipmentCandidates(
    @Request() req,
    @CurrentRoleContext() roleContext: RoleContext,
    @Query('destinationCity') destinationCity?: string,
  ) {
    return this.service.getBulkShipmentCandidates(req.user, destinationCity, roleContext);
  }

  // This agent's own OPEN shipments — so the UI can offer "add to the
  // batch already headed to Iringa" instead of always starting a new one.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Get('bulk-shipments/open')
  getMyOpenBulkShipments(@Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    return this.service.getMyOpenBulkShipments(req.user, roleContext);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Post('bulk-shipments')
  createBulkShipment(@Request() req, @Body() dto: any, @CurrentRoleContext() roleContext: RoleContext) {
    return this.service.createBulkShipment(req.user, dto, roleContext);
  }

  // Add more parcels to an already-open shipment later the same day.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Post('bulk-shipments/:id/add-parcels')
  addParcelsToShipment(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: any,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.addParcelsToShipment(req.user, Number(id), dto, roleContext);
  }

  // The transport this office can load a shehena onto: its own and its partners'.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Get('shehena/transport')
  shehenaTransport(@Request() req) {
    return this.service.officeTransport(req.user);
  }

  // The transporter's own view: the shehena offices loaded onto it.
  @UseGuards(JwtAuthGuard)
  @Get('shehena/as-transport')
  shehenaAsTransport(@Request() req) {
    return this.service.shehenaForTransporter(req.user);
  }

  // ── Shehena hand-over code (owner approved 2026-11-02) ──────────────────
  // Recover the code if dispatch succeeded but code issuance failed.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Post('shehena/:id/recover-code')
  recoverShehenaCode(
    @Request() req,
    @Param('id') id: string,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.recoverShehenaCode(req.user, Number(id), roleContext);
  }

  // Sending office: its dispatched shehena with their codes (to write on the package).
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Get('shehena/sent')
  shehenaSent(@Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    return this.service.shehenaSent(req.user, roleContext);
  }

  // Receiving office: shehena on the way to it.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Get('shehena/incoming')
  shehenaIncoming(@Request() req, @CurrentRoleContext() roleContext: RoleContext) {
    return this.service.shehenaIncoming(req.user, roleContext);
  }

  // Receiving office: the code (or a reason) receives every parcel in the shehena.
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Post('shehena/:id/receive')
  receiveShehena(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { code?: string; reason?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.receiveShehena(req.user, Number(id), body, roleContext);
  }

  // Transporter on KenteXa: types the code to confirm it took the shehena.
  @UseGuards(JwtAuthGuard)
  @Post('shehena/as-transport/:id/confirm')
  transporterConfirmShehena(@Request() req, @Param('id') id: string, @Body() body: { code?: string }) {
    return this.service.transporterConfirmShehena(req.user, Number(id), String(body?.code ?? ''));
  }

  // Dispatch a sealed bulk shipment with courier cost + receipt
  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN)
  @Patch('bulk-shipments/:id/dispatch')
  dispatchBulkShipment(
    @Request() req,
    @Param('id') id: string,
    @Body() dto: any,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.dispatchBulkShipment(req.user, Number(id), dto, roleContext);
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get()
  findAll() {
    return this.service.findAll();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':id/approve')
  approve(@Param('id') id: string) {
    return this.service.approve(Number(id));
  }

  // Training office mark ("ofisi ya mafunzo"): { isTraining: true | false }.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':id/training')
  setTrainingOffice(@Request() req, @Param('id') id: string, @Body('isTraining') isTraining: unknown) {
    return this.service.setTrainingOffice(req.user.id, Number(id), isTraining);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':id/suspend')
  suspend(@Param('id') id: string, @Body('reason') reason: string) {
    return this.service.suspend(Number(id), reason);
  }

  // Grants a Super Agent's founding-pilot free-order allowance (e.g. 50
  // for the first real Super Agent). Tracked only — see
  // SuperAgent.freeOrdersGranted/freeOrdersUsed.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch(':id/grant-free-orders')
  grantFreeOrders(@Param('id') id: string, @Body('count') count: number) {
    return this.service.grantFreeOrders(Number(id), Number(count));
  }

  // Records that a Super Agent paid down their outstanding platform-fee
  // balance (cash/mobile money collected outside the app) and unblocks
  // them once the balance drops below their billingThreshold.
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/billing-payment')
  recordBillingPayment(
    @Param('id') id: string,
    @Body('amount') amount: number,
    @Body('paymentMethod') paymentMethod: string,
    @Request() req: any,
  ) {
    return this.service.recordBillingPayment(Number(id), {
      amount: Number(amount),
      paymentMethod: paymentMethod || 'cash',
      adminUserId: req.user.id,
    });
  }

  // Records that a Super Agent has physically remitted COD cash they were
  // holding after collecting it at delivery (see SuperAgent.codCashHeld
  // and updateParcelStatus()'s COD-collection block).
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post(':id/cod-cash-remittance')
  recordCodCashRemittance(
    @Param('id') id: string,
    @Body('amount') amount: number,
    @Body('paymentMethod') paymentMethod: string,
    @Body('reference') reference: string,
    @Request() req: any,
  ) {
    return this.service.recordCodCashRemittance(Number(id), {
      amount: Number(amount),
      paymentMethod: paymentMethod || 'cash',
      reference,
      adminUserId: req.user.id,
    });
  }

  // ── Admin: Seller manual-shipment billing (mirrors the Super Agent
  //    endpoints above — same founding-pilot free-order + accumulating-
  //    balance model, applied to createSellerShipment() instead) ─────────
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/sellers/:id/grant-free-orders')
  grantSellerFreeOrders(
    @Param('id') id: string,
    @Body('count') count: number,
  ) {
    return this.service.grantSellerFreeOrders(Number(id), Number(count));
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Post('admin/sellers/:id/billing-payment')
  recordSellerBillingPayment(
    @Param('id') id: string,
    @Body('amount') amount: number,
    @Body('paymentMethod') paymentMethod: string,
    @Request() req: any,
  ) {
    return this.service.recordSellerBillingPayment(Number(id), {
      amount: Number(amount),
      paymentMethod: paymentMethod || 'cash',
      adminUserId: req.user.id,
    });
  }

  // ── Admin: courier cost reimbursement ledger ────────────────────────────────
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Get('admin/courier-cost-ledger')
  getCourierCostLedger() {
    return this.service.getCourierCostLedger();
  }

  // Mark a parcel's or bulk shipment's courier cost as settled with the agent
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  @Patch('admin/courier-cost/:type/:idOrTrackingNumber/settle')
  markCostSettled(
    @Param('type') type: 'parcel' | 'bulk',
    @Param('idOrTrackingNumber') id: string,
  ) {
    return this.service.markCostSettled(type, id);
  }
  // ══ Intercity route table (admin) ══════════════════════════════════════

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Post('admin/seed-routes')
  seedRoutes() {
    return this.service.seedRoutes();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Get('admin/routes')
  getAllRoutes() {
    return this.service.getAllRoutes();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Post('admin/routes')
  upsertRoute(@Body() dto: any) {
    return this.service.upsertRoute(dto);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Delete('admin/routes/:id')
  deleteRoute(@Param('id', ParseIntPipe) id: number) {
    return this.service.deleteRoute(id);
  }

  // ══ Agent performance (admin) ═══════════════════════════════════════════

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Get('admin/performance')
  getAllAgentsPerformance() {
    return this.service.getAllAgentsPerformance();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Get('admin/performance/:id')
  getAgentPerformance(@Param('id', ParseIntPipe) id: number) {
    return this.service.getAgentPerformance(id);
  }

  // ══ Route lookup (public — used by checkout for ETA) ════════════════════

  @Get('route/:origin/:destination')
  getRoute(
    @Param('origin') origin: string,
    @Param('destination') destination: string,
  ) {
    return this.service.getRoute(
      decodeURIComponent(origin),
      decodeURIComponent(destination),
    );
  }

  // ══ Collection fee config ═══════════════════════════════════════════════

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Get('admin/collection-fees')
  getCollectionFees() {
    return this.service.getCollectionFees();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN, UserRole.MANAGER)
  @Post('admin/collection-fees')
  setCollectionFee(
    @Body() body: { city: string; urbanFee: number; ruralFee: number },
  ) {
    return this.service.setCollectionFee(
      body.city,
      body.urbanFee,
      body.ruralFee,
    );
  }

  // ══ Seller shipments ════════════════════════════════════════════════════

  // Selling is universal (classifieds/products both create fine without a
  // formal SellerProfile — see products/classifieds services), so this
  // never required a role the plain listing itself never required. But
  // shipping a real parcel through the Super Agent network — creating an
  // Order, moving goods, sometimes escrow — IS the exact "operational
  // logistics" action the 2026-08-28 identity-verification architecture
  // audit is about: role/permission answers WHICH business a caller may
  // act for, never whether the real person behind the account has been
  // identity-verified at all. Gated on the resolved caller's own identity
  // level, same table CREATE_SHIPMENT already declared (unused) since
  // Phase 1. ADMIN/MANAGER staff are exempt — they call this
  // administratively (billing tools), not as a commerce participant
  // shipping their own goods; an active SUPER_AGENT already clears any
  // level requirement automatically (getLevel() returns 4 for one).
  // The boda fee KenteXa would set for a COD delivery (shown on the seller's form).
  @UseGuards(JwtAuthGuard)
  @Get('shipments/boda-fee')
  async sellerBodaFee(@Request() req, @Query('to') to?: string, @Query('city') city?: string) {
    return { fee: await this.service.previewCodBodaFee(req.user, String(to || ''), String(city || '')) };
  }

  // The seller's saved shop place for pay-on-delivery boda pickups (asked once, 2026-10-25).
  @UseGuards(JwtAuthGuard)
  @Get('shipments/last-pickup')
  async lastSellerPickup(@Request() req, @Query('city') city?: string) {
    return { pickup: await this.service.getLastCodPickup(req.user, city || 'Dar es Salaam') };
  }

  // The seller set the shop place on the send form: kept so it is not asked again (2026-11-03).
  @UseGuards(JwtAuthGuard)
  @Post('shipments/pickup-place')
  async setSellerPickupPlace(@Request() req, @Body() body: any) {
    return this.service.setSellerPickupPlace(req.user, body || {});
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard)
  @Post('shipments')
  async createSellerShipment(
    @Request() req,
    @Body() body: any,
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    // Active-role authority, never the legacy req.user.role field — an
    // admin/manager operating as another role must clear the same
    // verification gate as everyone else.
    const isActiveStaff =
      roleContext?.roleType === AccountRoleType.ADMIN ||
      roleContext?.roleType === AccountRoleType.MANAGER;
    if (!isActiveStaff) {
      await this.verification.requireFeature(req.user.id, Feature.CREATE_SHIPMENT);
    }
    // I2G: acting workspace/profile/billing profile come from the authenticated context, never the body.
    const scope = await this.sellerScope.resolveScope(req.user.id, req.user, roleContext);
    return this.service.createSellerShipment(req.user, body, scope);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('shipments/:trackingNumber/transport')
  updateShipmentTransport(
    @Param('trackingNumber') tn: string,
    @Request() req,
    @Body() body: any,
  ) {
    return this.service.updateShipmentTransport(req.user, tn, body);
  }

  @UseGuards(JwtAuthGuard, RoleContextGuard, ActiveRoleGuard)
  @RequireActiveRole(AccountRoleType.SUPER_AGENT)
  @Patch('shipments/:trackingNumber/arrived')
  confirmArrived(
    @Param('trackingNumber') tn: string,
    @Request() req,
    @Body() body: { city?: string; note?: string },
    @CurrentRoleContext() roleContext: RoleContext,
  ) {
    return this.service.confirmShipmentArrived(req.user, tn, body, roleContext);
  }

  @UseGuards(JwtAuthGuard)
  @Post('shipments/:trackingNumber/request-delivery')
  requestDelivery(
    @Param('trackingNumber') tn: string,
    @Request() req,
    @Body() body: { agentId: number; agreedFee?: number; address?: string },
  ) {
    return this.service.buyerRequestDelivery(req.user, tn, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post('shipments/:trackingNumber/self-pickup')
  selfPickup(@Param('trackingNumber') tn: string, @Request() req) {
    return this.service.buyerSelfPickup(req.user, tn);
  }

  @UseGuards(JwtAuthGuard)
  @Get('shipments/my')
  getMyShipments(@Request() req) {
    return this.service.getMyShipments(req.user);
  }

  // Was any-phone-you-type — a logged-in user could look up any other
  // phone number's parcels (sender name, delivery address, description)
  // with zero ownership check. Restricted to the caller's own account
  // phone, matching how every other "my X" endpoint on this controller
  // already scopes to req.user.
  @UseGuards(JwtAuthGuard)
  @Get('shipments/buyer')
  getBuyerParcels(@Request() req) {
    return this.service.getBuyerParcels(req.user.phone || '');
  }

  // ── Available agents for last-mile at destination city ───────────────────
  @Get('shipments/agents/:city')
  getAgentsForDelivery(@Param('city') city: string) {
    return this.agentsService.findByCity(decodeURIComponent(city));
  }

  // ── Admin: Hub Management ─────────────────────────────────────────────────
  @Get('admin/super-agents')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  adminGetAll(@Query('status') status?: string) {
    return this.service.adminGetAllSuperAgents(status);
  }

  @Patch('admin/super-agents/:id/assign-hub')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  adminAssignHub(
    @Param('id') id: string,
    @Body()
    dto: {
      hubCity: string;
      hubName: string;
      hubAddress?: string;
      coverageZones?: string[];
    },
  ) {
    return this.service.adminAssignHub(Number(id), dto);
  }

  @Get('admin/hub-summary')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  adminHubSummary() {
    return this.service.adminGetHubSummary();
  }

  // Referral program (Phase 4) — admin audit visibility
  @Get('admin/referrals')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(UserRole.ADMIN)
  adminReferrals() {
    return this.verification.getAllReferrals();
  }
}
