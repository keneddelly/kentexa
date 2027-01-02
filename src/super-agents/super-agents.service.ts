import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { darMatch } from '../boda-rates/dar-boda-zones';
import { nearestDarPlace } from '../boda-rates/dar-nearest';
import { geoPoint } from '../location-intelligence/place-match';
import { OfficePriceService } from './office-price.service';
import { ShipmentActivationService } from '../shipments/shipment-activation.service';
import { customerCollectsSelf, withOfficePhone } from './office-sms';
import { ShehenaTransportService } from './shehena-transport.service';
import { ShehenaCodeService } from './shehena-code.service';
import { checkChargedAmount, isDarEsSalaam } from './office-price';
import { OfficeBodaFeeService } from './office-boda-fee.service';
import { COD_MESSAGES, codText1, isSameCity } from './cod-sms';
import { agentCodSplit, codCollectedOrderUpdate, settleManualAgentCod } from './agent-cod-settlement';
import { settleOrderOnDelivery } from '../orders/order-delivery-sync';
import { insertSellerCodPickupTask } from '../shipments/pickup-tasks.service';
import { offerTaskToSellerPartners } from '../partner-invitations/seller-agent-partner-gate';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, DataSource, In, IsNull, ILike } from 'typeorm';
import { randomBytes, randomInt, scryptSync, timingSafeEqual, createHash } from 'crypto';
import { assertFirstMileComplete } from '../shipments/first-mile-guard';
import { PaymentEvidenceService } from '../payments/payment-evidence.service';
import {
  SuperAgent,
  SuperAgentStatus,
  CITY_CODES,
  TANZANIA_CITIES,
} from './entities/super-agent.entity';
import { IntercityRoute } from './entities/intercity-route.entity';
import { TANZANIA_ROUTE_SEEDS } from '../database/seed-routes';
import { Parcel, ParcelStatus, ParcelTracking } from './entities/parcel.entity';
import { ParcelCustodyEvent } from './entities/parcel-custody-event.entity';
import { ShippingRate } from './entities/shipping-rate.entity';
import { BulkShipment, BulkShipmentStatus } from './entities/bulk-shipment.entity';
import { Shipment, ShipmentStatus } from '../shipments/entities/shipment.entity';
import { projectShipment } from '../shipments/shipment-projection';
import { linkIntakeShipment, linkIntakeShipmentWithin } from '../shipments/intake-shipment';
import { issueWalkInClaimReceipt } from '../shipments/shipment-claim-receipt';
import { User, UserRole } from '../users/entities/user.entity';
import { Agent, AgentStatus } from '../agents/entities/agent.entity';
import { AgentTransaction } from '../agents/entities/agent-transaction.entity';
import {
  Order,
  OrderSource,
  OrderStatus,
  OrderPaymentMethod,
  PaymentStatus as OrderPaymentStatus,
} from '../orders/entities/order.entity';
import { BatchParcel } from '../daily-batches/entities/batch-parcel.entity';
import {
  COD_HANDLING_FEE_PERCENT,
  COD_HANDLING_FEE_KENTEXA_SHARE_PERCENT,
  COD_HANDLING_FEE_AGENT_SHARE_PERCENT,
} from '../cod/cod-policy.config';
import { SmsService } from '../sms/sms.service';
import { WalletService } from '../wallet/wallet.service';
import { MoneyRoutingService } from '../money-routing/money-routing.service';
import { OrderReleaseService } from '../money-routing/order-release.service';
import { ownershipFlag } from '../ownership/ownership-feature-flags.service';
import { SellerScope, assertResourceInBusinessScope } from '../business/seller-scope.service';
import { BusinessCustomerService } from '../business/business-customer.service';
import { mergeActiveRole } from '../users/utils/merge-active-role.util';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { CommerceProfilesService } from '../commerce-profiles/commerce-profiles.service';
import { CommerceProfileScopeService } from '../commerce-profiles/commerce-profile-scope.service';
import {
  CommerceProfileType,
  CommerceProfileStatus,
} from '../commerce-profiles/entities/commerce-profile.entity';
import { TransportAssignment, AssignmentStatus } from '../transport/entities/transport-assignment.entity';
import { JourneyLeg, JourneyLegType, JourneySelection, JourneySelectionStatus } from '../transport/entities/journey-selection.entity';
import { InvoicesService } from '../invoices/invoices.service';
import { AuditLogService } from '../audit-log/audit-log.service';
import { Payment, PaymentStatus } from '../payments/entities/payment.entity';
import { FRONTEND_URL } from '../config/urls.config';
import { SellerProfile } from '../seller/entities/seller-profile.entity';
import { Sale, SaleStatus } from '../sales/entities/sale.entity';
import { VerificationService } from '../identity/verification.service';
import { IdentityVerificationStatus } from '../identity/entities/identity-profile.entity';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import { RoleContextService } from '../role-context/role-context.service';
import {
  AccountRoleStatus,
  AccountRoleType,
  RoleProfileType,
} from '../role-context/entities/account-role.entity';
import { RoleContext } from '../role-context/role-context.types';
import { LocationIntelligenceService } from '../location-intelligence/location-intelligence.service';
import { toValidatedPoint } from '../location-intelligence/location-provider.interface';
import { customerParcelNumber, customerTrackRef, smsSafeName } from './customer-parcel-number';
import { isIntercity } from './region-match';
import { readAgentBasePoint } from '../shipments/pickup-pin';
import { isTrainingOffice } from './training-office';
import { FEE_LOCKED_TEXT, lockedAccounts } from '../kentexa-fee/paid-up-gate';

/** "Weka mahali pa ofisi" (office map point from the phone's GPS). */
export const OFFICE_POINT_METHOD = 'device_gps';

/** Opening an office (owner 2026-10-13): ID sent in to apply, ID verified to be approved. */
export const OFFICE_SIGNUP_MESSAGES = {
  identityFirst: 'Tuma kitambulisho chako kwanza, kisha omba kufungua ofisi.',
  identityRejected: 'Kitambulisho chako kilikataliwa. Kituma tena kwanza.',
  nameRequired: 'Andika jina la ofisi.',
  placeRequired: 'Chagua mahali ofisi ilipo kutoka kwenye orodha.',
  pointRequired: 'Weka mahali pa ofisi kwa GPS: bonyeza "Weka mahali pa ofisi" ukiwa ofisini.',
  noPhone: 'Akaunti yako haina namba ya simu. Iweke kwenye akaunti kwanza.',
  submitted: 'Ombi la ofisi limepokelewa. Linasubiri idhini ya KenteXa; ofisi haitaonekana kwa wateja hadi iidhinishwe.',
  approveNeedsVerified: 'Kitambulisho cha mwenye ofisi hii bado hakijathibitishwa. Thibitisha kitambulisho kwanza.',
} as const;
export const OFFICE_POINT_MESSAGES = { saved: 'Mahali pa ofisi pamehifadhiwa.' } as const;

// Default Kentexa platform fee per Super-Agent-collected counter order,
// past the free-order allowance. Real per-agent columns
// (SuperAgent.platformFeePerOrder/billingThreshold) default to this value
// but can be overridden per Super Agent — never branch on a specific
// agent's id/name in code. Accrues onto SuperAgent.outstandingBalance,
// paid down via recordBillingPayment() below.
export const SUPER_AGENT_PLATFORM_FEE = 1000;

// Which side of a hand-off is allowed to move a parcel into each status via
// updateParcelStatus(). The origin hub (Parcel.superAgent) owns everything
// up through dispatch; only the receiving hub (Parcel.destinationSuperAgent)
// may declare a parcel arrived/awaiting/delivered — this is what stops the
// sending Super Agent from accidentally (or mistakenly) firing the
// customer's "it has arrived" SMS from their own outgoing-parcel view.
const ORIGIN_ONLY_STATUSES = new Set([
  ParcelStatus.RECEIVED_AT_HUB,
  ParcelStatus.VERIFIED,
  ParcelStatus.READY_FOR_DISPATCH,
  ParcelStatus.DISPATCHED,
  ParcelStatus.IN_TRANSIT,
]);
const DESTINATION_ONLY_STATUSES = new Set([
  ParcelStatus.ARRIVED_AT_HUB,
  ParcelStatus.AWAITING_BUYER,
  ParcelStatus.OUT_FOR_DELIVERY,
  ParcelStatus.DELIVERED,
]);

// Stage-based gating — separate from (and in addition to) the role-based
// sets above. The role check alone can never fire for a single-hub
// same-city parcel (myRole: 'both', no separate destinationSuperAgent
// ever assigned), which let a Super Agent mistakenly jump straight to
// "arrived at hub" mid-shipment (before ever dispatching) or re-apply an
// intake step after the parcel had already moved on. These sets gate on
// what stage the parcel is ACTUALLY at, regardless of who's clicking.
// Deliberately does not touch DISPATCHED/IN_TRANSIT/TRANSFERRED_HUB —
// this method's own multi-hop transit-hub flow legitimately re-applies
// those for each additional leg of the journey.
const PRE_DISPATCH_STATUSES = new Set([
  ParcelStatus.PENDING,
  ParcelStatus.COLLECTION_REQUESTED,
  ParcelStatus.COLLECTED_BY_AGENT,
  ParcelStatus.RECEIVED_AT_HUB,
  ParcelStatus.VERIFIED,
  ParcelStatus.READY_FOR_DISPATCH,
]);
const ORIGIN_INTAKE_STATUSES = new Set([
  ParcelStatus.RECEIVED_AT_HUB,
  ParcelStatus.VERIFIED,
  ParcelStatus.READY_FOR_DISPATCH,
]);
const DESTINATION_REACHED_STATUSES = new Set([
  ParcelStatus.ARRIVED_AT_HUB,
  ParcelStatus.AWAITING_BUYER,
  ParcelStatus.OUT_FOR_DELIVERY,
  ParcelStatus.DELIVERED,
  ParcelStatus.SELF_PICKUP,
]);

// Internal AI Intelligence architecture (CLAUDE.md) — only the Logistics
// milestones it actually names get an ActivityEvent, not every one of
// ParcelStatus's ~15 operational states. Emitting all of them per parcel
// would be noise, not intelligence; intermediate states (VERIFIED,
// READY_FOR_DISPATCH, ARRIVED_AT_HUB, AWAITING_BUYER, OUT_FOR_DELIVERY,
// etc.) are deliberately left out.
const TRACKING_STATUS_TO_EVENT_TYPE: Partial<Record<ParcelStatus, string>> = {
  [ParcelStatus.RECEIVED_AT_HUB]: 'PARCEL_RECEIVED',
  [ParcelStatus.DISPATCHED]: 'PARCEL_TRANSFERRED',
  [ParcelStatus.TRANSFERRED_HUB]: 'PARCEL_TRANSFERRED',
  [ParcelStatus.DELIVERED]: 'PARCEL_DELIVERED',
  [ParcelStatus.SELF_PICKUP]: 'PARCEL_DELIVERED',
  [ParcelStatus.RETURNED]: 'PARCEL_DELIVERY_FAILED',
};

@Injectable()
export class SuperAgentsService {
  constructor(
    @InjectRepository(SuperAgent)
    private superAgentRepo: Repository<SuperAgent>,
    @InjectRepository(TransportAssignment)
    private transportAssignmentRepo: Repository<TransportAssignment>,
    @InjectRepository(Parcel) private parcelRepo: Repository<Parcel>,
    @InjectRepository(ParcelTracking)
    private trackingRepo: Repository<ParcelTracking>,
    @InjectRepository(ShippingRate) private rateRepo: Repository<ShippingRate>,
    @InjectRepository(BulkShipment) private bulkRepo: Repository<BulkShipment>,
    @InjectRepository(IntercityRoute)
    private routeRepo: Repository<IntercityRoute>,
    @InjectRepository(Order) private orderRepo: Repository<Order>,
    @InjectRepository(Agent) private agentRepo: Repository<Agent>,
    @InjectRepository(AgentTransaction)
    private agentTransactionRepo: Repository<AgentTransaction>,
    @InjectRepository(BatchParcel)
    private batchParcelRepo: Repository<BatchParcel>,
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(Payment) private paymentRepo: Repository<Payment>,
    @InjectRepository(SellerProfile)
    private sellerProfileRepo: Repository<SellerProfile>,
    @InjectRepository(Sale) private saleRepo: Repository<Sale>,
    private smsService: SmsService,
    private dataSource: DataSource,
    private businessCustomerService: BusinessCustomerService,
    private inAppNotif: InAppNotificationService,
    private commerceProfiles: CommerceProfilesService,
    private profileScope: CommerceProfileScopeService,
    private invoicesService: InvoicesService,
    private auditLog: AuditLogService,
    private verification: VerificationService,
    private activityEvents: ActivityEventService,
    private walletService: WalletService,
    private roleContextService: RoleContextService,
    private locationIntelligence: LocationIntelligenceService,
    private moneyRouting: MoneyRoutingService,
    private orderRelease: OrderReleaseService,
    private paymentEvidence: PaymentEvidenceService,
    // The office price rule (pickup, transport, delivery, total) for the counter.
    // Optional only so hand-built test instances keep constructing.
    @Optional() private officePrices?: OfficePriceService,
    // The KenteXa Dar boda fee: the default COD delivery fee on a seller shipment.
    @Optional() private bodaFees?: OfficeBodaFeeService,
    // One shipment engine for every order (owner 2026-10-25): a seller's sale booked
    // through it is confirmed and started by the same activation as the send form.
    @Optional() private shipmentActivation?: ShipmentActivationService,
    @Optional() private shehenaTransport?: ShehenaTransportService,
    // Shehena hand-over code (owner approved 2026-11-02).
    @Optional() private shehenaCodes?: ShehenaCodeService,
  ) {}

  // Multi-Business Authority Stage 1B. Centralizes every "resolve THIS
  // caller's own SuperAgent hub to act as it" lookup that used to be
  // duplicated as a bare `superAgentRepo.findOne({where:{user:{id}}}})`
  // across this file. AccountRole now permits multiple super_agent rows
  // per user (one per Business) -- unreachable today because apply()'s
  // own "already have a super agent application" guard (below) still
  // blocks a second SuperAgent row from ever being created, but this
  // helper makes that dependency explicit and fails closed (never
  // arbitrarily resolves one of several) rather than silently trusting
  // the guard to hold forever. Every call site below already null-checks
  // the result and throws its own Forbidden/BadRequest/NotFound
  // accordingly, so treating "ambiguous" the same as "not found" here is
  // safe and requires no call-site changes beyond the lookup itself.
  private async resolveActingSuperAgent(userId: number, relations?: Record<string, boolean>): Promise<SuperAgent | null> {
    const matches = await this.superAgentRepo.find({ where: { user: { id: userId } }, order: { id: 'ASC' }, relations });
    return matches.length === 1 ? matches[0] : null;
  }

  // ── Generate tracking number KTX-DAR-MZA-000001 ──────────────────────────
  // ── Generate agent code SA-DAR-001 ────────────────────────────────────────
  // ── Generate bulk shipment code ───────────────────────────────────────────
  private generateBulkCode(
    originCity: string,
    destinationCity: string,
  ): string {
    const originCode =
      CITY_CODES[originCity] || originCity.substring(0, 3).toUpperCase();
    const destCode =
      CITY_CODES[destinationCity] ||
      destinationCity.substring(0, 3).toUpperCase();
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rand = Math.random().toString(36).substring(2, 5).toUpperCase();
    return `BULK-${originCode}-${destCode}-${date}-${rand}`;
  }

  // ── Add tracking event ────────────────────────────────────────────────────
  private async addTrackingEvent(
    parcel: Parcel,
    status: ParcelStatus,
    city: string,
    note: string,
    updatedBy: string,
    handlerInfo?: {
      phone?: string;
      location?: string;
      type?: 'super_agent' | 'local_agent' | 'system';
    },
    trackingAlreadySaved = false,
  ) {
    if (!trackingAlreadySaved) await this.trackingRepo
      .save(
        this.trackingRepo.create({
          parcel,
          status,
          city,
          note,
          updatedBy,
          handlerPhone: handlerInfo?.phone || null,
          handlerLocation: handlerInfo?.location || null,
          handlerType: handlerInfo?.type || 'system',
        } as any),
      )
      .catch((e) => console.warn('Tracking event save failed:', e.message));

    // Internal AI Intelligence — one choke point covers every parcel's
    // status lifecycle regardless of which of the several places created
    // it (orders/super-agents/shipments/daily-batches), since they all
    // funnel status changes through this shared method.
    const eventType = TRACKING_STATUS_TO_EVENT_TYPE[status];
    if (eventType) {
      const sellerId = parcel.seller?.id ?? parcel.order?.seller?.id ?? null;
      const sellerProfile = sellerId
        ? await this.commerceProfiles
            .findForUserByType(sellerId, CommerceProfileType.BUSINESS)
            .catch(() => null)
        : null;
      this.activityEvents.record({
        eventType,
        category: ActivityCategory.LOGISTICS,
        actorType: handlerInfo?.type || 'system',
        businessId: sellerProfile?.id ?? null,
        relatedUserId: sellerId,
        targetType: 'parcel',
        targetId: parcel.id,
        metadata: { trackingNumber: parcel.trackingNumber, status, city },
      });
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SUPER AGENT REGISTRATION
  // ══════════════════════════════════════════════════════════════════════════

  async apply(
    user: User,
    dto: {
      businessName: string;
      // The office's place from the place list and its map point by GPS
      // (owner 2026-10-13); the phone comes from the account.
      place?: { providerKey?: string; providerPlaceId?: string };
      officePoint?: { latitude?: unknown; longitude?: unknown; accuracyM?: unknown };
      address: string;
      governmentId?: string;
      governmentIdImage?: string;
    },
  ) {
    const existing = await this.resolveActingSuperAgent(user.id);
    if (existing)
      throw new BadRequestException(
        'You already have a super agent application',
      );
    // Owner 2026-10-13: an office needs the account's ID sent in (waiting is
    // fine); the admin approves it only once the ID is VERIFIED. Until then the
    // office stays pending: hidden, no counter work, no money.
    const identity = await this.verification.getIdentityProfile(user.id);
    if (identity?.status === IdentityVerificationStatus.REJECTED) throw new BadRequestException(OFFICE_SIGNUP_MESSAGES.identityRejected);
    if (identity?.status !== IdentityVerificationStatus.PENDING && identity?.status !== IdentityVerificationStatus.VERIFIED) {
      throw new BadRequestException(OFFICE_SIGNUP_MESSAGES.identityFirst);
    }
    const businessName = String(dto?.businessName || '').trim().slice(0, 160);
    if (!businessName) throw new BadRequestException(OFFICE_SIGNUP_MESSAGES.nameRequired);
    const ref = dto?.place;
    const place = typeof ref?.providerKey === 'string' && typeof ref?.providerPlaceId === 'string'
      ? await this.locationIntelligence.resolve({ providerKey: ref.providerKey, providerPlaceId: ref.providerPlaceId }).catch(() => null)
      : null;
    const regionName = String(place?.regionName || '').trim();
    if (!place || !regionName) throw new BadRequestException(OFFICE_SIGNUP_MESSAGES.placeRequired);
    // The office point (GPS at the office) is optional at sign-up: the owner can register
    // from anywhere and set the point later, when at the office, from settings.
    const point: { latitude: number | null; longitude: number | null } = dto?.officePoint
      ? readAgentBasePoint(dto.officePoint)
      : { latitude: null, longitude: null };
    const phone = String(user.phone || '').trim();
    if (!phone) throw new BadRequestException(OFFICE_SIGNUP_MESSAGES.noPhone);
    const address = String(dto?.address || '').trim().slice(0, 300) || place.displayLabel || null;

    const cityCode =
      CITY_CODES[regionName] || regionName.substring(0, 3).toUpperCase();
    const agentCode = `SA-${cityCode}-${Date.now().toString(36).toUpperCase().slice(-4)}`;

    const agent = this.superAgentRepo.create({
      user,
      agentCode,
      cityCode,
      businessName,
      // Same place fields as the settings place picker (updateMyHubLocation);
      // the map point is the GPS one, which later place-picker saves keep.
      city: regionName,
      regionId: place.regionId ?? null, regionName,
      districtId: place.districtId ?? null, districtName: place.districtName ?? null,
      wardId: place.wardId ?? null, wardName: place.wardName ?? null,
      locationLabel: place.displayLabel,
      locationProviderKey: place.providerKey, locationProviderPlaceId: place.providerPlaceId ?? null,
      latitude: point.latitude, longitude: point.longitude,
      locationResolutionMethod: point.latitude != null ? OFFICE_POINT_METHOD : null,
      address,
      phone,
      governmentId: dto.governmentId,
      governmentIdImage: dto.governmentIdImage || null,
      status: SuperAgentStatus.PENDING,
      commissionRate: 10,
      shippingRates: {},
    });

    const saved = await this.superAgentRepo.save(agent);

    // A new office waits for admin approval (approve() activates the office,
    // the account role and the business profile). Existing offices are untouched.
    await this.roleContextService.syncOperationalRole({
      userId: user.id,
      roleType: AccountRoleType.SUPER_AGENT,
      status: AccountRoleStatus.PENDING,
      profileType: RoleProfileType.SUPER_AGENT,
      profileId: saved.id,
    });
    await this.commerceProfiles
      .syncStatusByLink('superAgentId', saved.id, CommerceProfileStatus.PENDING)
      .catch(() => {});

    try {
      await this.commerceProfiles.createProfile({
        ownerId: user.id,
        type: CommerceProfileType.HUB,
        displayName: saved.businessName,
        usernameSeed: saved.businessName,
        photoUrl: user.avatarUrl,
        location: saved.city,
        status: CommerceProfileStatus.PENDING,
        superAgentId: saved.id,
      });
    } catch {}

    return Object.assign(saved, { message: OFFICE_SIGNUP_MESSAGES.submitted });
  }

  async getMyProfile(user: User, roleContext?: RoleContext) {
    let agent: SuperAgent | null = null;
    if (roleContext?.roleType === AccountRoleType.SUPER_AGENT &&
        roleContext.userId === user.id && roleContext.profileId) {
      agent = await this.superAgentRepo.findOne({
        where: { id: roleContext.profileId, userId: user.id },
        relations: { workspace: { business: true } },
      });
      if (agent && agent.workspaceId != null && agent.workspaceId !== roleContext.workspaceId) {
        agent = null;
      }
    } else {
      agent = await this.resolveActingSuperAgent(user.id);
    }
    if (!agent) throw new NotFoundException('Super agent profile not found');
    return agent;
  }

  async updateMyProfile(user: User, dto: { businessName?: string; phone?: string; address?: string }) {
    const agent = await this.getMyProfile(user);
    if (typeof dto.businessName === 'string' && dto.businessName.trim()) agent.businessName = dto.businessName.trim().slice(0, 160);
    if (typeof dto.phone === 'string') agent.phone = dto.phone.trim().slice(0, 40) || null;
    if (typeof dto.address === 'string') agent.address = dto.address.trim().slice(0, 300) || null;
    return this.superAgentRepo.save(agent);
  }

  /**
   * "📍 Weka mahali pa ofisi": the office's exact map point from the phone's
   * GPS, same rules as the agent base point (inside Tanzania, accuracy <= 500 m).
   * Marked locationResolutionMethod = 'device_gps' so a later place-picker
   * save keeps it (updateMyHubLocation). Used by the no-agent office card.
   */
  async setMyOfficePoint(user: User, body: { latitude?: unknown; longitude?: unknown; accuracyM?: unknown }) {
    const agent = await this.getMyProfile(user);
    const point = readAgentBasePoint(body);
    await this.dataSource.query(
      `UPDATE public.super_agent SET latitude = $2, longitude = $3, "locationResolutionMethod" = $4 WHERE id = $1`,
      [agent.id, point.latitude, point.longitude, OFFICE_POINT_METHOD]);
    return { officePointSet: true, officePointByGps: true, message: OFFICE_POINT_MESSAGES.saved };
  }

  /** Whether this office has a map point, and whether it came from GPS (for the settings screen). */
  async getOfficePointStatus(superAgentId: number) {
    const rows: any[] = await this.dataSource.query(
      `SELECT latitude, longitude, "locationResolutionMethod" AS method FROM public.super_agent WHERE id = $1`, [superAgentId]);
    const r = Array.isArray(rows) ? rows[0] : null;
    const set = r?.latitude != null && r?.longitude != null;
    return { officePointSet: set, officePointByGps: set && r.method === OFFICE_POINT_METHOD };
  }

  /** Canonical hub-location write: the client selects a place reference only;
   * all geographic facts are re-resolved by Kentexa on the server. */
  async updateMyHubLocation(user: User, selection: { providerKey?: string; providerPlaceId?: string; addressDetail?: string }) {
    const agent = await this.getMyProfile(user);
    if (!selection?.providerKey || !selection?.providerPlaceId) {
      throw new BadRequestException('A selected Kentexa place is required');
    }
    const place = await this.locationIntelligence.resolve({
      providerKey: selection.providerKey,
      providerPlaceId: selection.providerPlaceId,
    });
    if (!place) throw new BadRequestException('Selected place could not be resolved');
    const point = toValidatedPoint(place.latitude, place.longitude);
    agent.locationLabel = place.displayLabel;
    // An exact GPS point set with "Weka mahali pa ofisi" is kept: the place's
    // centre point is only approximate. A moved office presses the GPS button again.
    if (!(await this.getOfficePointStatus(agent.id)).officePointByGps) {
      agent.latitude = point.latitude ?? null;
      agent.longitude = point.longitude ?? null;
      agent.locationResolutionMethod = place.resolutionMethod;
    }
    agent.locationProviderKey = place.providerKey;
    agent.locationProviderPlaceId = place.providerPlaceId ?? null;
    agent.regionId = place.regionId ?? null;
    agent.regionName = place.regionName ?? null;
    agent.districtId = place.districtId ?? null;
    agent.districtName = place.districtName ?? null;
    agent.wardId = place.wardId ?? null;
    agent.wardName = place.wardName ?? null;
    // Compatibility during migration: existing route/hub code keys city by region.
    if (place.regionName) {
      agent.city = place.regionName;
      agent.cityCode = CITY_CODES[place.regionName] || place.regionName.substring(0, 3).toUpperCase();
    }
    const detail = typeof selection.addressDetail === 'string' ? selection.addressDetail.trim().slice(0, 300) : '';
    agent.address = detail || place.displayLabel;
    return this.superAgentRepo.save(agent);
  }

  // ── Public: hub info for CommerceProfile.js — never earnings/rates ───────
  async findPublicByUserId(userId: number) {
    const agent = await this.superAgentRepo.findOne({
      where: { user: { id: userId } },
    });
    // A training office has no public hub page.
    if (!agent || agent.status !== SuperAgentStatus.ACTIVE || isTrainingOffice(agent)) return null;
    return {
      businessName: agent.businessName,
      city: agent.city,
      cityCode: agent.cityCode,
      agentCode: agent.agentCode,
      rating: Number(agent.rating),
      totalRatings: agent.totalRatings,
      totalParcelsHandled: agent.totalParcelsHandled,
      totalParcelsDelivered: agent.totalParcelsDelivered,
      coverageCitiesOrigin: agent.coverageCitiesOrigin,
      coverageCitiesDestination: agent.coverageCitiesDestination,
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SHIPPING RATES (set by super agent)
  // ══════════════════════════════════════════════════════════════════════════

  async setShippingRates(
    user: User,
    rates: {
      id?: number;
      destinationCity: string;
      ratePerKg: number;
      minimumCharge: number;
      estimatedDays: number;
    }[],
  ) {
    const agent = await this.getMyProfile(user);
    if (agent.status !== SuperAgentStatus.ACTIVE)
      throw new ForbiddenException('Your account must be active to set rates');

    for (const rate of rates) {
      // Used to silently drop any route to a destination not in the
      // hardcoded ~26-city TANZANIA_CITIES list — a real route to any town
      // outside that list saved with no error and just vanished. Super
      // Agents ship to real districts/wards, not only regional capitals, so
      // this only requires a non-empty destination now.
      if (!rate.destinationCity?.trim()) continue;
      // A row sent with its id is that office row (e.g. an old free-text
      // destination re-picked from the region list): it is updated in place,
      // destination included, never duplicated. Another office's id is ignored.
      const existing =
        (rate.id != null
          ? await this.rateRepo.findOne({ where: { id: rate.id, superAgent: { id: agent.id }, originCity: agent.city } })
          : null) ??
        (await this.rateRepo.findOne({
          where: {
            superAgent: { id: agent.id },
            originCity: agent.city,
            destinationCity: rate.destinationCity,
          },
        }));
      if (existing) {
        existing.destinationCity = rate.destinationCity;
        existing.ratePerKg = rate.ratePerKg;
        existing.minimumCharge = rate.minimumCharge;
        existing.estimatedDays = rate.estimatedDays;
        await this.rateRepo.save(existing);
      } else {
        await this.rateRepo.save(
          this.rateRepo.create({
            superAgent: agent,
            originCity: agent.city,
            destinationCity: rate.destinationCity,
            ratePerKg: rate.ratePerKg,
            minimumCharge: rate.minimumCharge,
            estimatedDays: rate.estimatedDays,
          }),
        );
      }
    }
    return { message: 'Shipping rates updated successfully' };
  }

  /** The calling office's own active rates only; never another office's row. */
  async getMyShippingRates(user: User) {
    const agent = await this.getMyProfile(user);
    return this.rateRepo.find({
      where: { superAgent: { id: agent.id }, originCity: agent.city, isActive: true },
      order: { destinationCity: 'ASC' },
    });
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SHIPPING CALCULATOR
  // ══════════════════════════════════════════════════════════════════════════

  // ── Estimate shipping fee at product-posting time ─────────────────────────
  // Seller doesn't know the buyer's destination yet, so we return a
  // min/avg/max range across all active routes from their origin city.
  async estimateShippingFromOrigin(originCity: string, weightKg: number) {
    const rates = await this.rateRepo.find({
      where: { originCity, isActive: true },
    });

    if (!rates.length) {
      return {
        available: false,
        message: `No shipping rates configured yet for ${originCity}. Enter your shipping fee manually.`,
      };
    }

    const costs = rates.map((rate) => {
      const calculated = weightKg * Number(rate.ratePerKg);
      return Math.max(calculated, Number(rate.minimumCharge));
    });

    const min = Math.min(...costs);
    const max = Math.max(...costs);
    const avg = parseFloat(
      (costs.reduce((s, c) => s + c, 0) / costs.length).toFixed(2),
    );

    return {
      available: true,
      originCity,
      weightKg,
      routeCount: rates.length,
      min: Math.round(min),
      max: Math.round(max),
      suggested: Math.round(avg),
    };
  }

  async calculateShipping(
    originCity: string,
    destinationCity: string,
    weightKg: number,
  ) {
    const rate = await this.rateRepo.findOne({
      where: { originCity, destinationCity, isActive: true },
      relations: { superAgent: true },
    });

    if (!rate) {
      return {
        available: false,
        message: `No shipping rate available from ${originCity} to ${destinationCity}`,
      };
    }

    const calculated = weightKg * Number(rate.ratePerKg);
    const total = Math.max(calculated, Number(rate.minimumCharge));

    return {
      available: true,
      originCity,
      destinationCity,
      weightKg,
      ratePerKg: Number(rate.ratePerKg),
      minimumCharge: Number(rate.minimumCharge),
      shippingCost: total,
      estimatedDays: rate.estimatedDays,
      superAgentName: rate.superAgent?.businessName,
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PARCEL MANAGEMENT
  // ══════════════════════════════════════════════════════════════════════════

  // Seller creates parcel when handing over to super agent

  // ── Create offline intercity order + parcel ──────────────────────────────
  // For BiS/seller customers who paid outside KenteXa (M-Pesa direct)
  // Creates a paid order + parcel + sends SMS tracking to customer
  async createOfflineIntercityOrder(
    superAgentUser: User,
    dto: {
      // Sender — walk-in at the counter (no KenteXa account needed)
      senderName: string;
      senderPhone: string;
      // Recipient
      recipientName: string;
      recipientPhone: string;
      destinationCity: string;
      destinationSuperAgentId?: number;
      // Explicit execution topology. A destination hub does not imply Van.
      servicePath?: 'local_agent' | 'van' | 'intercity';
      deliveryAddress: string;
      // Parcel details
      description: string; // what's inside — "nguo", "vifaa vya ujenzi" etc
      weightKg?: number;
      parcelSize?: string; // small | medium | large
      // Thamani ya Mzigo — required, not optional. Was typed here already
      // but never actually read anywhere below; the parcel had no column
      // to persist it to, so it was silently dropped on every submission.
      declaredValue: number;
      // Fee collected at counter
      shippingFeeCollected: number;
      paymentMethod?: string; // cash | mpesa | airtel
      notes?: string;
      // Required only when shippingFeeCollected differs from the office price rule's total.
      priceChangeReason?: string;
      requestKey: string; // stable across lost-response retries, new for each parcel
    },
    roleContext?: RoleContext,
  ) {
    const superAgent = roleContext?.roleType === AccountRoleType.SUPER_AGENT
      ? await this.superAgentRepo.findOne({
          where: {
            id: roleContext.profileId,
            user: { id: superAgentUser.id },
            status: SuperAgentStatus.ACTIVE,
          },
        })
      : null;
    if (
      !superAgent || !roleContext || roleContext.roleType !== AccountRoleType.SUPER_AGENT ||
      roleContext.userId !== superAgentUser.id || roleContext.profileId !== superAgent.id ||
      (superAgent.workspaceId != null && superAgent.workspaceId !== roleContext.workspaceId)
    ) throw new ForbiddenException('An active Super Agent hub in the selected workspace must register this receipt');
    // Kufungwa (owner 2026-11-17): an office whose Ada ya KenteXa debt reached the lock level
    // registers no new parcel until it pays (kentexa-fee/paid-up-gate.ts).
    if ((await lockedAccounts(this.dataSource, 'office', [superAgent.id])).has(superAgent.id)) {
      throw new ForbiddenException(FEE_LOCKED_TEXT.office);
    }

    // Thamani ya Mzigo — required, numeric, greater than zero. Matches this
    // method's own existing convention (manual inline checks, no
    // class-validator DTO on this endpoint — see the controller's
    // `@Body() dto: any`), rather than introducing a second validation
    // mechanism just for this one field.
    // Validate counter fields before hashing, quoting, or writing records.
    const requiredText: Array<[string, unknown]> = [
      ['Jina la mtumaji', dto.senderName], ['Simu ya mtumaji', dto.senderPhone],
      ['Jina la mpokeaji', dto.recipientName], ['Simu ya mpokeaji', dto.recipientPhone],
      ['Mji wa mpokeaji', dto.destinationCity], ['Anwani ya mpokeaji', dto.deliveryAddress],
      ['Maelezo ya mzigo', dto.description],
    ];
    for (const [label, value] of requiredText) {
      if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${label} inahitajika`);
    }
    const paymentMethod = dto.paymentMethod ?? 'cash';
    if (!['cash', 'mpesa', 'airtel'].includes(paymentMethod)) {
      throw new BadRequestException('Njia ya malipo haijatambulika');
    }
    const rawShippingFeeCollected: unknown = dto.shippingFeeCollected;
    const shippingFeeCollected = Number(rawShippingFeeCollected);
    if (rawShippingFeeCollected === undefined || rawShippingFeeCollected === null ||
        rawShippingFeeCollected === '' || !Number.isFinite(shippingFeeCollected) || shippingFeeCollected < 0) {
      throw new BadRequestException('Ada iliyokusanywa lazima iwe namba halali isiyo chini ya sifuri');
    }
    const rawWeightKg: unknown = dto.weightKg;
    if (rawWeightKg !== undefined && rawWeightKg !== null && rawWeightKg !== '') {
      const weight = Number(rawWeightKg);
      if (!Number.isFinite(weight) || weight <= 0) throw new BadRequestException('Uzito lazima uwe zaidi ya sifuri');
    }

    const declaredValue = Number(dto.declaredValue);
    if (!dto.declaredValue || !Number.isFinite(declaredValue) || declaredValue <= 0) {
      throw new BadRequestException(
        'Thamani ya mzigo inahitajika na lazima iwe zaidi ya sifuri',
      );
    }
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(dto.requestKey || ''))
      throw new BadRequestException('A unique parcel request key is required');
    const payloadHash = createHash('sha256').update(JSON.stringify({
      senderName: dto.senderName, senderPhone: dto.senderPhone,
      recipientName: dto.recipientName, recipientPhone: dto.recipientPhone,
      destinationCity: dto.destinationCity,
      destinationSuperAgentId: dto.destinationSuperAgentId == null
        ? null : Number(dto.destinationSuperAgentId),
      servicePath: dto.servicePath || 'intercity',
      deliveryAddress: dto.deliveryAddress, description: dto.description,
      weightKg: dto.weightKg ?? null, parcelSize: dto.parcelSize ?? null,
      declaredValue, shippingFeeCollected,
      paymentMethod, notes: dto.notes ?? null,
      priceChangeReason: dto.priceChangeReason ?? null,
    })).digest('hex');

    // Fast replay path: a successful counter request must remain replayable even
    // if the office changes its price rules after the original receipt was issued.
    // The transaction below keeps its own duplicate check to close concurrent races.
    const [existingReceipt] = await this.dataSource.query(
      `SELECT "createdByUserId", "shippingFeeCollectedByAgentId",
        "offlineRequestPayloadHash", "offlineReceiptSnapshot"
       FROM public."order" WHERE "offlineRequestKey" = $1`,
      [dto.requestKey],
    );
    if (existingReceipt) {
      if (existingReceipt.createdByUserId !== superAgentUser.id ||
          existingReceipt.shippingFeeCollectedByAgentId !== superAgent.id ||
          existingReceipt.offlineRequestPayloadHash !== payloadHash ||
          !existingReceipt.offlineReceiptSnapshot) {
        throw new ConflictException('Parcel request key was already used for different details');
      }
      return {
        ...existingReceipt.offlineReceiptSnapshot,
        replayed: true,
        senderSmsSent: false,
        message: 'Kifurushi hiki tayari kimesajiliwa. Tumia risiti ileile; angalia SMS kabla ya kuituma tena.',
      };
    }

    const originCity = superAgent.city;
    const destinationCity = dto.destinationCity;
    const weightKg = dto.weightKg || 0.5;
    const servicePath = dto.servicePath || 'intercity';
    if (!['local_agent', 'van', 'intercity'].includes(servicePath))
      throw new BadRequestException('Invalid parcel service path');

    // Office price rule: the same quote the counter preview showed. The agent may charge
    // a different amount, but only with a saved reason. The breakdown goes on the invoice
    // and the receipt (pickup, transport, delivery, total).
    let priceBreakdown: Record<string, any> | null = null;
    if (this.officePrices) {
      const quote = await this.officePrices.quoteFor(superAgent, {
        destinationCity, declaredValue, weightKg: dto.weightKg ?? null, servicePath, deliveryAddress: dto.deliveryAddress,
      });
      let check: { changed: boolean; reason: string | null };
      try {
        check = checkChargedAmount(quote, shippingFeeCollected, dto.priceChangeReason);
      } catch (e: any) {
        if (e?.message === 'REASON_REQUIRED') {
          throw new BadRequestException(
            `Ada uliyoweka ni tofauti na bei ya ofisi (TZS ${quote.total.toLocaleString('en-US')}). Andika sababu ya kubadilisha bei.`,
          );
        }
        throw new BadRequestException('Ada uliyokusanya si sahihi');
      }
      priceBreakdown = { ...quote, charged: shippingFeeCollected, changed: check.changed, changeReason: check.reason };
    }

    const outcome = await this.dataSource.transaction(async (manager) => {
        // Serialize free-order allowance and dashboard totals for this hub.
        await manager.query('SELECT id FROM public.super_agent WHERE id = $1 FOR UPDATE', [superAgent.id]);
        const currentAgent = await manager.getRepository(SuperAgent).findOne({ where: { id: superAgent.id } });
        const [prior] = await manager.query(`SELECT "createdByUserId", "shippingFeeCollectedByAgentId",
          "offlineRequestPayloadHash", "offlineReceiptSnapshot"
          FROM public."order" WHERE "offlineRequestKey" = $1`, [dto.requestKey]);
        if (prior) {
          if (prior.createdByUserId !== superAgentUser.id ||
              prior.shippingFeeCollectedByAgentId !== superAgent.id ||
              prior.offlineRequestPayloadHash !== payloadHash || !prior.offlineReceiptSnapshot)
            throw new ConflictException('Parcel request key was already used for different details');
          return { replayed: true as const, receipt: prior.offlineReceiptSnapshot };
        }
        if (!currentAgent || currentAgent.status !== SuperAgentStatus.ACTIVE) {
          throw new ForbiddenException('Receiving hub is no longer active');
        }
    // 1. Create a minimal order record — for tracking purposes only
    //    No seller, no product, no escrow. source = 'offline_intercity'
    const order = this.orderRepo.create({
      source: 'offline_intercity' as any,
      offlineRequestKey: dto.requestKey,
      offlineRequestPayloadHash: payloadHash,
      manualBuyerName: dto.recipientName,
      manualBuyerPhone: dto.recipientPhone,
      manualProductName: dto.description,
      deliveryAddress: dto.deliveryAddress,
      phone: dto.recipientPhone,
      quantity: 1,
      totalAmount: shippingFeeCollected,
      baseAmount: shippingFeeCollected,
      sellerAmount: 0, // no seller
      platformFeeAmount: 0, // KenteXa commission tracked separately on parcel
      deliveryAmount: 0,
      paymentStatus: 'paid' as any,
      // IN_TRANSIT, not the default 'preparing' a fresh unhandled order
      // sits at — this order is already fully processed below (parcel
      // created as RECEIVED_AT_HUB, payment already collected, earnings
      // already recorded). Leaving it at 'preparing' made it
      // indistinguishable from a genuine untouched seller order, so
      // re-entering its number into "Agizo la KenteXa" later found it
      // still "receivable" and showed the collect-cash-from-seller flow
      // for a walk-in order that was never a seller's order at all and
      // had nothing left to receive.
      status: 'in_transit' as any,
      shippingMethod: 'agent',
      seller: null,
      notes: dto.notes || null,
      createdByUserId: superAgentUser.id,
      shippingFeeCollected: shippingFeeCollected,
      shippingFeeCollectedByAgentId: superAgent.id,
      shippingFeeCollectedAt: new Date(),
    } as any);

    const savedOrder = await manager.getRepository(Order).save(order as any) as unknown as Order;
    const trackingNumber = `KTX-ORD-${savedOrder.id}`;
    await manager.getRepository(Order).update(savedOrder.id, { trackingNumber });

    // 2. Super agent earnings = the FULL cash they physically collected —
    // not a commission. Kentexa never holds this money (unlike an online
    // order, where escrow makes a commissionRate cut the correct model);
    // the agent keeps 100% of what they collected at the counter, and
    // Kentexa's own compensation is the separate flat platform fee
    // tracked below (platformFeeCharged). This used to compute a 10%
    // commission here — inconsistent with the other manual-order path
    // (superAgentReceiveOrder's manual branch), which already correctly
    // uses the full amount, and made "Mapato" show a number with no real
    // money behind it (an agent who collected TZS 5,000 cash saw TZS 500
    // "earned," 90% short of what was actually in their hand).
    const agentEarnings = Number(shippingFeeCollected) || 0;

    // A city can contain multiple hubs. Never assign a walk-in parcel to an
    // arbitrary first match; the selected hub must still be active and in
    // the resolved destination city at the moment this transaction writes.
    // Training offices reach only training offices; real offices only real ones.
    const destinationHubs = await manager.getRepository(SuperAgent).find({
      where: { city: ILike(destinationCity), status: SuperAgentStatus.ACTIVE, isTrainingOffice: isTrainingOffice(superAgent) },
      order: { id: 'ASC' },
    });
    const requestedHubId = dto.destinationSuperAgentId == null ? null : Number(dto.destinationSuperAgentId);
    if (requestedHubId !== null && (!Number.isSafeInteger(requestedHubId) || requestedHubId <= 0))
      throw new BadRequestException('Invalid destination hub');
    if (servicePath !== 'local_agent' && destinationHubs.length > 1 && requestedHubId === null)
      throw new BadRequestException('Choose a destination hub for this transport path');
    const destAgent = servicePath === 'local_agent'
      ? null
      : requestedHubId === null
        ? destinationHubs[0] || null
        : destinationHubs.find(hub => hub.id === requestedHubId);
    if (requestedHubId !== null && !destAgent)
      throw new BadRequestException('Destination hub is not active in the selected city');

    // Check if route has a transit city (e.g. Dar→Mbinga via Songea)
    const route = await this.routeRepo.findOne({
      where: { originCity, destinationCity, isActive: true },
    });
    const transitCity = (route as any)?.transitCity || null;

    // Calculate expected arrival date
    const estimatedDays = route?.estimatedDays || 2;
    const expectedArrival = new Date();
    expectedArrival.setDate(expectedArrival.getDate() + estimatedDays);
    const expectedArrivalStr = expectedArrival.toISOString().split('T')[0];

    // 3b. Founding-pilot free-order check — computed once per created
    // parcel, never re-run on a retry of an already-succeeded request, so
    // a duplicate/replayed submission can't consume the allowance twice.
    // Ada ya KenteXa (owner approved 2026-11-03): the counter no longer charges a flat
    // TZS 1,000 here. KentexaFeeService charges 10% of the shipping fee from the records
    // (min 200, cap 5,000, after the free parcels), and the counter never refuses a parcel.
    const platformFeeCharged = 0;
    const platformFeeWaived = 0;

    // 4. Create parcel
    const parcel = this.parcelRepo.create({
      trackingNumber,
      order: savedOrder,
      seller: null,
      buyer: null,
      senderName: dto.senderName,
      senderPhone: dto.senderPhone,
      superAgent: superAgent,
      destinationSuperAgent: destAgent || null,
      transportMethod: servicePath,
      originCity,
      destinationCity,
      transitCity,
      expectedArrival: expectedArrivalStr,
      deliveryAddress: dto.deliveryAddress,
      recipientName: dto.recipientName,
      buyerPhone: dto.recipientPhone,
      weightKg,
      parcelSize: dto.parcelSize || 'small',
      description: dto.description,
      declaredValue,
      declaredValueCurrency: 'TZS',
      estimatedShippingFee: shippingFeeCollected,
      actualShippingFee: shippingFeeCollected,
      superAgentEarnings: agentEarnings,
      platformFeeCharged,
      platformFeeWaived,
      status: ParcelStatus.RECEIVED_AT_HUB, // already at hub — super agent has it
    } as any);

    const savedParcel = (await manager.getRepository(Parcel).save(
      parcel as any,
    )) as unknown as Parcel;
    // The database gives the waybill on insert; the insert does not return it.
    const [stored] = await manager.query(
      `SELECT "waybillNumber", "createdAt" FROM public.parcel WHERE id = $1`, [savedParcel.id],
    );
    savedParcel.waybillNumber = stored?.waybillNumber ?? null;
    const customerNumber = customerParcelNumber({
      trackingNumber, waybillNumber: savedParcel.waybillNumber,
      createdAt: stored?.createdAt ?? savedParcel.createdAt,
    });

    // Aggregate the free-order/fee counters onto the Super Agent's own
    // record — same tracked-only principle as the parcel-level fields above.
    // totalEarnings/totalParcelsHandled were missing here entirely — every
    // counter order registered through this endpoint (the flagship
    // walk-in flow) permanently undercounted both on the admin dashboard,
    // since this is the only write site for this specific event.
    await manager.getRepository(SuperAgent).update(superAgent.id, {
      totalPlatformFeesCharged:
        Number(currentAgent.totalPlatformFeesCharged) + platformFeeCharged,
      totalPlatformFeesWaived:
        Number(currentAgent.totalPlatformFeesWaived) + platformFeeWaived,
      totalEarnings: Number(currentAgent.totalEarnings) + agentEarnings,
      totalParcelsHandled: currentAgent.totalParcelsHandled + 1,
    });

    // Custody evidence and the public tracking history commit together.
    await manager.getRepository(ParcelCustodyEvent).insert({
      parcelId: savedParcel.id,
      eventKind: 'origin_hub_received',
      operationKey: `offline-counter-received:${savedOrder.id}`,
      fromCustodianType: null,
      fromCustodianId: null,
      toCustodianType: 'super_agent',
      toCustodianId: superAgent.id,
      actorSource: 'account_role',
      actorUserId: superAgentUser.id,
      actorAccountRoleId: roleContext.accountRoleId,
      actorRoleType: roleContext.roleType,
      actorWorkspaceId: roleContext.workspaceId ?? null,
      actorProviderId: null,
      hubId: superAgent.id,
      assignmentId: null,
      evidenceRef: null,
    });
    await manager.getRepository(ParcelTracking).insert({
      parcel: savedParcel,
      status: ParcelStatus.RECEIVED_AT_HUB,
      city: originCity,
      note: `Imepokewa na ${superAgent.businessName} — ${originCity}. Inasubiri kutumwa kwenda ${destinationCity}.`,
      updatedBy: superAgent.businessName,
      handlerPhone: superAgent.phone || null,
      handlerLocation: superAgent.address || originCity,
      handlerType: 'super_agent',
    });

    // Gate 3: a parcel registered at the desk converges on the same
    // lifecycle as one booked through the send form -- Shipment -> Journey
    // -> Parcel -> custody. The Shipment carries this receipt's own number;
    // the Journey has one HUB_INTAKE leg naming THIS desk (from the
    // authenticated role context above), which is also who may collect the
    // sender's cash. Confined to a savepoint: the desk's receipt never fails
    // because of it.
    const linkedShipment = await linkIntakeShipmentWithin(manager, {
      parcelId: savedParcel.id, channel: 'walk_in', actorUserId: superAgentUser.id,
      deskHub: { superAgentId: superAgent.id, paymentMethod: paymentMethod },
    }, (error) => console.warn('Walk-in Shipment link failed:', (error as any)?.message));
    // The receipt credential is issued once, at the authorized desk, and
    // returned only in this intake response. It must not enter the persistent
    // invoice/receipt snapshot, logs, or public tracking.
    let shipmentClaim: { shipmentId: number; receiptSecret: string } | null = null;
    if (linkedShipment?.created) {
      const claimKey = process.env.SHIPMENT_CLAIM_HMAC_KEY;
      if (!claimKey || claimKey.length < 32) {
        // Keep desk intake available, but report a configuration failure:
        // silently omitting credentials would strand the customer's parcel.
        console.error('Walk-in claim receipt unavailable: SHIPMENT_CLAIM_HMAC_KEY not configured');
      } else {
        shipmentClaim = await issueWalkInClaimReceipt(manager, {
          shipmentId: linkedShipment.shipmentId,
          deskActorUserId: superAgentUser.id,
          hmacKey: claimKey,
        });
      }
    }

    // 6. Receipt — evidence the Super Agent received the sender's cash.
    // Reuses the same transactional receipt-number generator every other
    // paid invoice in the app uses; created already PAID since the money
    // changed hands before this call ever ran.
    const invoice = await this.invoicesService.recordManualPayment(
      savedOrder,
      {
        amount: shippingFeeCollected,
        paymentMethod: paymentMethod,
        agentId: superAgent.id,
        payerName: dto.senderName,
        payerPhone: dto.senderPhone,
        breakdown: priceBreakdown,
      },
      manager,
    );

    const receipt = {
      success: true, orderId: savedOrder.id, trackingNumber, originCity, destinationCity,
      // customerNumber: the one number on the receipt and in every SMS
      // (waybill from WAYBILL_CUSTOMER_FROM on, else KTX-ORD).
      waybillNumber: savedParcel.waybillNumber, customerNumber,
      destinationAgent: destAgent?.businessName || null, declaredValue,
      shippingFeeCollected: shippingFeeCollected, agentEarnings,
      receiptNumber: invoice.receiptNumber,
      receipt: {
        receiptNumber: invoice.receiptNumber, parcelReference: customerNumber, orderReference: trackingNumber,
        senderName: dto.senderName, senderPhone: dto.senderPhone,
        receiverName: dto.recipientName, receiverPhone: dto.recipientPhone,
        declaredValue, amountPaid: shippingFeeCollected, priceBreakdown,
        paymentMethod: paymentMethod, superAgentName: superAgent.businessName,
        superAgentCity: superAgent.city, status: 'paid', paidAt: invoice.paidAt,
        verifiedByKentexa: true,
      },
      billing: null, // Ada ya KenteXa is shown on its own card (kentexa-fee)
    };
    await manager.getRepository(Order).update(savedOrder.id, { offlineReceiptSnapshot: receipt });

    return { replayed: false as const, savedOrder, savedParcel, trackingNumber,
      platformFeeCharged, platformFeeWaived, invoice, receipt,
      shipmentClaim };
    });
    if (outcome.replayed) return {
      ...outcome.receipt, replayed: true, senderSmsSent: false,
      message: 'Kifurushi hiki tayari kimesajiliwa. Tumia risiti ileile; angalia SMS kabla ya kuituma tena.',
    };
    const { savedParcel, trackingNumber, platformFeeCharged, platformFeeWaived, invoice,
      receipt, shipmentClaim } = outcome;

    // Who declared the value and when — reuses the existing generic audit
    // log rather than building a second history mechanism. There is no
    // corresponding "changed" event anywhere, by design: this field has no
    // update endpoint, so declaration and lock happen in the same instant.
    await this.auditLog
      .record({
        actorId: superAgentUser.id,
        actorRole: 'super_agent',
        action: 'parcel.declared_value_set',
        entityType: 'parcel',
        entityId: savedParcel.id,
        newValue: { declaredValue, currency: 'TZS' },
      })
      .catch(() => {});

    await this.addTrackingEvent(
      savedParcel, ParcelStatus.RECEIVED_AT_HUB, originCity,
      `Imepokewa na ${superAgent.businessName} — ${originCity}. Inasubiri kutumwa kwenda ${destinationCity}.`,
      superAgent.businessName,
      { phone: superAgent.phone || undefined, location: superAgent.address || originCity, type: 'super_agent' },
      true,
    );

    // 7. SMS #1 — to the SENDER only, confirming the cash payment was
    // received. Never to the receiver — that SMS fires later, from
    // dispatchParcel(), only once the parcel actually leaves for transport.
    let senderSmsSent = false;
    try {
      senderSmsSent = await this.smsService.sendSms(
        dto.senderPhone,
        withOfficePhone(`${smsSafeName(superAgent.businessName)}\n\n` +
          `Habari ${dto.senderName}, malipo yako ya TZS ${shippingFeeCollected.toLocaleString()} yamepokewa kwa kifurushi ${receipt.customerNumber}. ` +
          `Thamani ya mzigo: TZS ${declaredValue.toLocaleString()}.\n\n` +
          `Risiti: ${invoice.receiptNumber}\n\n` +
          `Verified by Kentexa`, superAgent),
      );
    } catch (e: any) {
      console.warn('Sender payment SMS failed:', e?.message);
    }

    // Payment/receipt/parcel are already committed above — this is purely
    // the audit trail + SMS-attempt record, and never blocks the response.
    await this.auditLog
      .record({
        actorId: superAgentUser.id,
        actorRole: 'super_agent',
        action: 'parcel.payment_received',
        entityType: 'parcel',
        entityId: savedParcel.id,
        newValue: {
          receiptNumber: invoice.receiptNumber,
          amount: shippingFeeCollected,
          senderPhone: dto.senderPhone,
          senderSmsSent,
          platformFeeCharged,
          platformFeeWaived,
        },
      })
      .catch(() => {});

    return {
      ...receipt,
      shipmentClaim,
      senderSmsSent,
      message: senderSmsSent
        ? `Kifurushi kimesajiliwa. SMS ya malipo imetumwa kwa ${dto.senderPhone}.`
        : `Kifurushi kimesajiliwa. Risiti: ${invoice.receiptNumber}. SMS ya malipo haikutumwa — jaribu tena.`,
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // AUTO-ASSIGNMENT — find the right Super Agent for a city
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * Find the best active Super Agent for a given city.
   * Priority: highest rating → most parcels delivered (experience).
   * Used at order creation to auto-assign origin and destination agents.
   */
  async findAgentForCity(city: string): Promise<SuperAgent | null> {
    const agents = await this.superAgentRepo.find({
      where: { status: SuperAgentStatus.ACTIVE, city, isTrainingOffice: false },
    });
    if (!agents.length) return null;

    // Sort by rating desc, then by experience desc
    agents.sort((a, b) => {
      const ratingDiff = Number(b.rating) - Number(a.rating);
      if (Math.abs(ratingDiff) > 0.1) return ratingDiff;
      return b.totalParcelsDelivered - a.totalParcelsDelivered;
    });
    return agents[0];
  }

  /**
   * List every active Super Agent hub in a city — for a dispatching Super
   * Agent to manually pick who should receive a parcel (bus/courier
   * hand-off to another hub), instead of only relying on the single
   * best-ranked auto-assignment above. Public-safe fields only.
   */
  async findAllActiveByCity(city: string, excludeAgentId?: number, actingIsTraining = false) {
    // Case-insensitive — the caller's city string doesn't always land in
    // the exact case a Super Agent registered under (found while tracing
    // why this returned empty for a real active hub's own region).
    const agents = await this.superAgentRepo.find({
      // Same kind only: a training office lists training offices, a real one real offices.
      where: { status: SuperAgentStatus.ACTIVE, city: ILike(city), isTrainingOffice: actingIsTraining },
      order: { rating: 'DESC' } as any,
    });
    return agents
      .filter((a) => a.id !== excludeAgentId)
      .map((a) => ({
        id: a.id,
        userId: a.user?.id,
        businessName: a.businessName,
        city: a.city,
        address: a.address,
        rating: Number(a.rating),
      }));
  }

  /**
   * Get the route information between two cities.
   * Returns estimated days, fee, and transport method.
   */
  async getRoute(
    originCity: string,
    destinationCity: string,
  ): Promise<IntercityRoute | null> {
    return this.routeRepo.findOne({
      where: { originCity, destinationCity, isActive: true },
    });
  }

  /**
   * Called after every successful delivery — updates agent rating and stats.
   * onTime: whether the parcel arrived within estimatedDays.
   * newRating: 1-5 score from the buyer/system (null = no explicit rating).
   */
  async recordDelivery(
    agentId: number,
    onTime: boolean,
    newRating?: number,
  ): Promise<void> {
    const agent = await this.superAgentRepo.findOne({ where: { id: agentId } });
    if (!agent) return;

    const updates: Partial<SuperAgent> = {
      totalParcelsDelivered: agent.totalParcelsDelivered + 1,
      totalParcelsDelayed: onTime
        ? agent.totalParcelsDelayed
        : agent.totalParcelsDelayed + 1,
    };

    if (newRating != null && newRating >= 1 && newRating <= 5) {
      // Rolling weighted average: keeps history without storing every rating
      const totalR = agent.totalRatings + 1;
      const newAvg =
        (Number(agent.rating) * agent.totalRatings + newRating) / totalR;
      updates.rating = parseFloat(newAvg.toFixed(2));
      updates.totalRatings = totalR;
    }

    await this.superAgentRepo.update(agentId, updates);
  }

  /**
   * Record a lost parcel against this agent's stats.
   */
  async recordLostParcel(agentId: number): Promise<void> {
    await this.superAgentRepo.increment({ id: agentId }, 'totalParcelsLost', 1);
    // Lost parcels also penalise rating — deduct 0.5 points (capped at 1.0 minimum)
    const agent = await this.superAgentRepo.findOne({ where: { id: agentId } });
    if (!agent) return;
    const penalised = Math.max(1.0, Number(agent.rating) - 0.5);
    await this.superAgentRepo.update(agentId, { rating: penalised });
  }

  /**
   * Record a complaint against this agent.
   */
  async recordComplaint(agentId: number): Promise<void> {
    await this.superAgentRepo.increment({ id: agentId }, 'totalComplaints', 1);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // INTERCITY ROUTE MANAGEMENT (admin)
  // ══════════════════════════════════════════════════════════════════════════

  async getAllRoutes() {
    return this.routeRepo.find({
      order: { originCity: 'ASC', destinationCity: 'ASC' },
    });
  }

  async seedRoutes() {
    let seeded = 0;
    let skipped = 0;
    for (const route of TANZANIA_ROUTE_SEEDS) {
      const existing = await this.routeRepo.findOne({
        where: {
          originCity: route.originCity,
          destinationCity: route.destinationCity,
        },
      });
      if (!existing) {
        await this.routeRepo.save(
          this.routeRepo.create({ ...route, isActive: true } as any),
        );
        seeded++;
      } else {
        skipped++;
      }
    }
    return { seeded, skipped, total: TANZANIA_ROUTE_SEEDS.length };
  }

  async upsertRoute(dto: {
    originCity: string;
    destinationCity: string;
    estimatedDays: number;
    baseShippingFee: number;
    perKgFee?: number;
    primaryTransport?: string;
    notes?: string;
    isActive?: boolean;
    transitCity?: string;
    leg1Days?: number;
    leg2Days?: number;
  }) {
    const existing = await this.routeRepo.findOne({
      where: {
        originCity: dto.originCity,
        destinationCity: dto.destinationCity,
      },
    });
    if (existing) {
      await this.routeRepo.update(existing.id, { ...dto });
      return this.routeRepo.findOne({ where: { id: existing.id } });
    }
    return this.routeRepo.save(
      this.routeRepo.create({ ...dto, isActive: dto.isActive ?? true } as any),
    );
  }

  async deleteRoute(id: number) {
    await this.routeRepo.delete(id);
    return { message: 'Route deleted' };
  }

  // totalParcelsDelivered/totalParcelsDelayed were dead columns — only ever
  // written by recordDelivery(), which nothing in the codebase calls. This
  // computes both live from real Parcel rows instead, the same proven
  // approach getDashboard() already uses for its own "delivered" count
  // (just a true full count here, not that method's take:50 cap). A
  // delivered parcel counts as delayed when it arrived after its own
  // expectedArrival date.
  private async getLiveDeliveryStats(
    superAgentId: number,
  ): Promise<{ delivered: number; delayed: number; onTimeRate: number | null }> {
    const [delivered, deliveredParcels] = await Promise.all([
      this.parcelRepo.count({
        where: { superAgent: { id: superAgentId }, status: ParcelStatus.DELIVERED },
      }),
      this.parcelRepo.find({
        where: { superAgent: { id: superAgentId }, status: ParcelStatus.DELIVERED },
        select: { expectedArrival: true, deliveredTime: true },
      }),
    ]);
    const delayed = deliveredParcels.filter(
      (p) =>
        p.expectedArrival &&
        p.deliveredTime &&
        new Date(p.deliveredTime) > new Date(p.expectedArrival),
    ).length;
    const onTimeRate =
      delivered > 0
        ? parseFloat((((delivered - delayed) / delivered) * 100).toFixed(1))
        : null;
    return { delivered, delayed, onTimeRate };
  }

  async getAgentPerformance(agentId: number) {
    const agent = await this.superAgentRepo.findOne({ where: { id: agentId } });
    if (!agent) throw new NotFoundException('Agent not found');
    const { delivered, delayed, onTimeRate } =
      await this.getLiveDeliveryStats(agentId);
    const handled = agent.totalParcelsHandled;
    const successRate =
      handled > 0 ? parseFloat(((delivered / handled) * 100).toFixed(1)) : null;
    return {
      agentId,
      city: agent.city,
      businessName: agent.businessName,
      agentCode: agent.agentCode,
      status: agent.status,
      // rating/totalRatings/totalParcelsLost/totalComplaints have no
      // submission mechanism anywhere in the app yet (no one can rate a
      // Super Agent or file a complaint against one today) — returned as
      // the column default until that feature exists, not fabricated.
      rating: Number(agent.rating),
      totalRatings: agent.totalRatings,
      totalParcelsHandled: handled,
      totalParcelsDelivered: delivered,
      totalParcelsLost: agent.totalParcelsLost,
      totalParcelsDelayed: delayed,
      totalComplaints: agent.totalComplaints,
      onTimeRate,
      successRate,
      totalEarnings: Number(agent.totalEarnings),
      pendingEarnings: Number(agent.pendingEarnings),
      commissionRate: Number(agent.commissionRate),
    };
  }

  async getAllAgentsPerformance() {
    const agents = await this.superAgentRepo.find({
      order: { city: 'ASC', rating: 'DESC' } as any,
    });
    return Promise.all(
      agents.map(async (agent) => {
        const { delivered } = await this.getLiveDeliveryStats(agent.id);
        return {
          id: agent.id,
          city: agent.city,
          businessName: agent.businessName,
          agentCode: agent.agentCode,
          status: agent.status,
          rating: Number(agent.rating),
          totalParcelsHandled: agent.totalParcelsHandled,
          totalParcelsDelivered: delivered,
          totalParcelsLost: agent.totalParcelsLost,
          totalComplaints: agent.totalComplaints,
          totalEarnings: Number(agent.totalEarnings),
          pendingEarnings: Number(agent.pendingEarnings),
          // Admin-facing so unremitted COD cash across the whole agent
          // network is visible in one place, not just per-agent dashboards.
          codCashHeld: Number(agent.codCashHeld),
        };
      }),
    );
  }

  async findAll() {
    return this.superAgentRepo.find({ order: { createdAt: 'DESC' } });
  }

  async approve(id: number) {
    const agent = await this.superAgentRepo.findOne({ where: { id } });
    if (!agent) throw new NotFoundException('Super agent not found');
    // An office is approved (or reactivated) only with the owner's ID VERIFIED.
    if (agent.user) {
      const identity = await this.verification.getIdentityProfile(agent.user.id);
      if (identity?.status !== IdentityVerificationStatus.VERIFIED) {
        throw new BadRequestException(OFFICE_SIGNUP_MESSAGES.approveNeedsVerified);
      }
    }
    agent.status = SuperAgentStatus.ACTIVE;
    const saved = await this.superAgentRepo.save(agent);
    if (agent.user) {
      await this.userRepo.update(agent.user.id, {
        role: UserRole.SUPER_AGENT,
        activeRoles: mergeActiveRole(agent.user.activeRoles, 'super_agent'),
      });
      // Not best-effort: without an AccountRole, this Super Agent has
      // nothing to ever resolve/switch into and stays locked out of the
      // role they were just approved for. See
      // RoleContextService.syncOperationalRole.
      await this.roleContextService.syncOperationalRole({
        userId: agent.user.id,
        roleType: AccountRoleType.SUPER_AGENT,
        status: AccountRoleStatus.ACTIVE,
        profileType: RoleProfileType.SUPER_AGENT,
        profileId: agent.id,
      });
    }
    await this.commerceProfiles
      .syncStatusByLink('superAgentId', id, CommerceProfileStatus.ACTIVE)
      .catch(() => {});

    // Referral program (Phase 4) -- this is the real end of the
    // register -> identity verified -> apply -> approved -> active
    // pipeline. Both steps are best-effort and never block approval.
    await this.verification.generateReferralCodeIfMissing(saved).catch(() => {});
    await this.verification.processReferralQualification(saved).catch(() => {});

    return saved;
  }

  async suspend(id: number, reason: string) {
    const agent = await this.superAgentRepo.findOne({ where: { id } });
    if (!agent) throw new NotFoundException('Super agent not found');
    agent.status = SuperAgentStatus.SUSPENDED;
    agent.rejectionReason = reason;
    if (agent.user) {
      await this.roleContextService.syncOperationalRole({
        userId: agent.user.id,
        roleType: AccountRoleType.SUPER_AGENT,
        status: AccountRoleStatus.SUSPENDED,
        profileType: RoleProfileType.SUPER_AGENT,
        profileId: agent.id,
      }).catch(() => {});
    }
    await this.commerceProfiles
      .syncStatusByLink('superAgentId', id, CommerceProfileStatus.SUSPENDED)
      .catch(() => {});
    return this.superAgentRepo.save(agent);
  }

  /**
   * Training office mark ("ofisi ya mafunzo"), admin only. Sets the office mark
   * and hides/shows its business profile(s) in one transaction, then records
   * who did it. Nothing else changes: the office keeps working for its staff.
   */
  async setTrainingOffice(adminUserId: number, id: number, isTraining: unknown) {
    if (typeof isTraining !== 'boolean') throw new BadRequestException('isTraining must be true or false');
    const result = await this.dataSource.transaction(async (m) => {
      const rows: any[] = await m.query(
        `SELECT id, "businessName", "isTrainingOffice" FROM public.super_agent WHERE id = $1 FOR UPDATE`, [id]);
      if (!rows[0]) throw new NotFoundException('Super agent not found');
      await m.query(`UPDATE public.super_agent SET "isTrainingOffice" = $2 WHERE id = $1`, [id, isTraining]);
      await m.query(`UPDATE public.commerce_profile SET "hiddenFromPublic" = $2 WHERE "superAgentId" = $1`, [id, isTraining]);
      return { businessName: rows[0].businessName as string, before: rows[0].isTrainingOffice === true };
    });
    if (result.before !== isTraining) {
      await this.activityEvents.record({
        eventType: isTraining ? 'SUPER_AGENT_MARKED_TRAINING' : 'SUPER_AGENT_UNMARKED_TRAINING',
        category: ActivityCategory.AGENT,
        actorId: adminUserId, actorType: 'admin',
        targetType: 'super_agent', targetId: id,
        metadata: { businessName: result.businessName },
        visibility: 'admin',
      });
    }
    return { id, isTrainingOffice: isTraining, changed: result.before !== isTraining };
  }

  async getCities() {
    return { cities: TANZANIA_CITIES, cityCodes: CITY_CODES };
  }

  // ── Admin: courier cost reimbursement ledger ────────────────────────────────
  // Shows what each Super Agent is owed (or owes back) for courier costs they
  // fronted, so admin can settle via their float/wallet.

  // ── Admin: mark a parcel's or bulk shipment's courier cost as settled ───────

  // ══════════════════════════════════════════════════════════════════════════
  // COLLECTION FEE CONFIG — admin-managed per-city collection fees
  // Stored as IntercityRoute rows with destinationCity = '_collection_fee'
  // so we don't need a new entity. originCity = the city, baseShippingFee = urban, perKgFee = rural.
  // ══════════════════════════════════════════════════════════════════════════

  async getCollectionFees() {
    const rows = await this.routeRepo.find({
      where: { destinationCity: '_collection_fee' },
    });
    return rows.map((r) => ({
      city: r.originCity,
      urbanFee: Number(r.baseShippingFee),
      ruralFee: Number(r.perKgFee),
    }));
  }

  async setCollectionFee(city: string, urbanFee: number, ruralFee: number) {
    const existing = await this.routeRepo.findOne({
      where: { originCity: city, destinationCity: '_collection_fee' },
    });
    if (existing) {
      await this.routeRepo.update(existing.id, {
        baseShippingFee: urbanFee,
        perKgFee: ruralFee,
      });
    } else {
      await this.routeRepo.save(
        this.routeRepo.create({
          originCity: city,
          destinationCity: '_collection_fee',
          estimatedDays: 0,
          baseShippingFee: urbanFee,
          perKgFee: ruralFee,
          isActive: true,
          notes: 'Collection fee config — not a transport route',
        } as any),
      );
    }
    return { city, urbanFee, ruralFee };
  }

  async getCollectionFeeForCity(
    city: string,
    isRural: boolean,
  ): Promise<number> {
    const row = await this.routeRepo.findOne({
      where: { originCity: city, destinationCity: '_collection_fee' },
    });
    if (row)
      return isRural ? Number(row.perKgFee) : Number(row.baseShippingFee);
    return isRural ? 3000 : 1500; // system defaults
  }

  // ══════════════════════════════════════════════════════════════════════════
  // TRACKING — public, no auth
  // ══════════════════════════════════════════════════════════════════════════

  async trackParcel(trackingNumber: string) {
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: {
        order: { buyer: true, seller: true, product: true },
        superAgent: true,
        destinationSuperAgent: true,
      },
    });
    if (!parcel)
      throw new NotFoundException(`Kifurushi ${trackingNumber} hakipatikani`);
    const tracking = await this.trackingRepo.find({
      where: { parcel: { id: parcel.id } },
      order: { createdAt: 'DESC' },
    });
    // L7: custody is the physical truth. Merge append-only custody evidence
    // into public history so a movement cannot disappear merely because a
    // legacy ParcelTracking write was missed. Actor/contact/evidence fields
    // stay private; the public projection exposes only event kind + time.
    const custody = await this.dataSource.getRepository(ParcelCustodyEvent).find({
      where: { parcelId: parcel.id },
      order: { recordedAt: 'DESC', id: 'DESC' },
    });

    // A parcel folded into a Shehena (consolidated) shipment carries its
    // own transport/last-mile info on the BulkShipment, not on itself —
    // tracking never looked there at all, so a Shehena-dispatched parcel's
    // page showed no transport details and no last-mile contact whenever
    // the receiving end was a manual contact (no destinationSuperAgent to
    // fall back to).
    const bulkShipment = (parcel as any).bulkShipmentId
      ? await this.bulkRepo
          .findOne({ where: { id: (parcel as any).bulkShipmentId } })
          .catch(() => null)
      : null;

    // Public tracking is deliberately a journey projection, not a customer
    // record. Tracking references may be shared with recipients and support
    // staff, so never expose phone numbers, street addresses, declared value,
    // seller WhatsApp, handler contacts, or free-form operational notes here.
    return {
      trackingNumber: parcel.trackingNumber,
      waybillNumber: parcel.waybillNumber ?? null, // step 2: display only
      status: parcel.status,
      originCity: (parcel as any).originCity,
      destinationCity: (parcel as any).destinationCity,
      transitCity: (parcel as any).transitCity || null,
      expectedArrival: (parcel as any).expectedArrival || null,
      estimatedDays: (parcel as any).estimatedDays || null,
      description:
        (parcel as any).description ||
        (parcel.order as any)?.manualProductName ||
        null,
      originAgent: parcel.superAgent?.businessName || null,
      destinationAgent:
        parcel.destinationSuperAgent?.businessName ||
        bulkShipment?.lastMileContactName ||
        null,
      busCompany:
        (parcel as any).busCompany ||
        (parcel.order as any)?.busCompany ||
        bulkShipment?.transportCompany ||
        null,
      dispatchTime: (parcel as any).dispatchTime || bulkShipment?.dispatchTime || null,
      arrivedAtHubTime: (parcel as any).arrivedAtHubTime || null,
      history: [
        ...tracking.map((t) => ({
          status: t.status,
          city: t.city,
          createdAt: t.createdAt,
          source: 'tracking',
        })),
        ...custody.map((e) => ({
          status: e.eventKind,
          city: null,
          createdAt: e.recordedAt,
          source: 'custody',
        })),
      ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    };
  }

  async trackByOrderId(orderId: number) {
    const parcel = await this.parcelRepo.findOne({
      where: { order: { id: orderId } },
      relations: {
        order: { buyer: true, seller: true, product: true },
        superAgent: true,
      },
    });
    if (parcel) return this.trackParcel(parcel.trackingNumber || '');

    // Fallback: check batch parcel
    const batchParcel = await this.batchParcelRepo
      ?.findOne({
        where: { order: { id: orderId } },
        relations: { order: true, zone: true },
      })
      .catch(() => null);

    if (batchParcel) {
      return {
        trackingNumber: batchParcel.trackingNumber,
        status: batchParcel.status,
        originCity: 'Dar es Salaam',
        destinationCity: 'Dar es Salaam',
        deliveryAddress: batchParcel.order?.deliveryAddress,
        zoneName: (batchParcel.zone as any)?.name,
        history: [],
      };
    }

    throw new NotFoundException(`Hakuna kifurushi kwa agizo #${orderId}`);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // DASHBOARD — what the Super Agent sees on login
  // ══════════════════════════════════════════════════════════════════════════

  // roleContext is optional so this stays usable from any context that
  // hasn't resolved one, but real operational data (parcels, buyer/seller
  // info) is only ever returned when the caller is CURRENTLY ACTIVE as
  // super_agent/admin -- possessing an approved SuperAgent profile is not
  // enough on its own. An applicant with no profile at all still gets the
  // plain 'not_applied' status regardless of active role, same as an
  // approved-but-inactive Super Agent still gets their real status back
  // (just without the operational payload) so the UI can say "switch to
  // Super Agent mode to see your dashboard" instead of a bare 403.
  /** Parcels received into and sent out of this office today (Africa/Dar_es_Salaam). */
  private async officeToday(officeId: number): Promise<{ received: number; sent: number } | null> {
    try {
      const [row] = await this.dataSource.query(
        `WITH day AS (
           SELECT (date_trunc('day', now() AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'UTC' AS start
         )
         SELECT COUNT(DISTINCT e."parcelId") FILTER (WHERE e."toCustodianType" = 'super_agent' AND e."toCustodianId" = $1) AS received,
                COUNT(DISTINCT e."parcelId") FILTER (WHERE e."fromCustodianType" = 'super_agent' AND e."fromCustodianId" = $1) AS sent
           FROM public.parcel_custody_event e, day
          WHERE e."recordedAt" >= day.start
            AND ((e."toCustodianType" = 'super_agent' AND e."toCustodianId" = $1)
              OR (e."fromCustodianType" = 'super_agent' AND e."fromCustodianId" = $1))`,
        [officeId]);
      return { received: Number(row?.received) || 0, sent: Number(row?.sent) || 0 };
    } catch {
      return null;
    }
  }

  async getDashboard(user: User, roleContext?: RoleContext) {
    let agent: SuperAgent | null = null;
    if (roleContext?.roleType === AccountRoleType.SUPER_AGENT &&
        roleContext.userId === user.id && roleContext.profileId) {
      // A user can own multiple offices. The active role's profileId is the
      // authority; never fall back to the ambiguous single-office resolver.
      agent = await this.superAgentRepo.findOne({
        where: { id: roleContext.profileId, userId: user.id },
      });
      if (agent && agent.workspaceId != null && agent.workspaceId !== roleContext.workspaceId) {
        return { status: agent.status, activeRoleRequired: true };
      }
    } else {
      const owned = await this.superAgentRepo.find({
        where: { user: { id: user.id } },
        relations: { workspace: { business: true } },
        order: { id: 'ASC' },
      });
      if (owned.length > 1) return { status: 'active_role_required', activeRoleRequired: true };
      agent = owned[0] || null;
    }
    if (!agent) return { status: 'not_applied' };
    const isActiveAsSuperAgent =
      roleContext?.roleType === AccountRoleType.SUPER_AGENT ||
      roleContext?.roleType === AccountRoleType.ADMIN;
    if (!isActiveAsSuperAgent || agent.status !== SuperAgentStatus.ACTIVE) {
      return { status: agent.status, activeRoleRequired: true };
    }

    const [originParcels, destParcels] = await Promise.all([
      this.parcelRepo.find({
        where: { superAgent: { id: agent.id } },
        relations: {
          order: { buyer: true, seller: true, product: true },
          destinationSuperAgent: true,
        },
        order: { createdAt: 'DESC' } as any,
        take: 50,
      }),
      this.parcelRepo.find({
        where: { destinationSuperAgent: { id: agent.id } },
        relations: {
          order: { buyer: true, seller: true, product: true },
          superAgent: true,
        },
        order: { createdAt: 'DESC' } as any,
        take: 50,
      }),
    ]);

    // Merge, deduplicate, add role
    const parcelMap = new Map<string, any>();
    for (const p of originParcels) {
      if (!p.trackingNumber) continue;
      parcelMap.set(p.trackingNumber, { ...p, myRole: 'origin' });
    }
    for (const p of destParcels) {
      if (!p.trackingNumber) continue;
      if (parcelMap.has(p.trackingNumber)) {
        parcelMap.get(p.trackingNumber).myRole = 'both';
      } else {
        parcelMap.set(p.trackingNumber, { ...p, myRole: 'destination' });
      }
    }

    // customerNumber: the number the customer holds (receipt/SMS), shown first on the counter.
    const parcels = [...parcelMap.values()].map((p) => ({ ...p, customerNumber: customerParcelNumber(p) }));

    // Live sum from the actual parcel records, not SuperAgent.totalEarnings
    // — a separately-incremented counter that can (and, in production, did)
    // drift from reality: it showed 4,300 for Bishoo's account when the
    // real sum of every parcel's own recorded earnings was 3,600. Same
    // computation getRevenueSummary() uses, so the two never disagree.
    const liveTotalEarnings = parcels.reduce(
      (sum, p) => sum + Number(p.superAgentEarnings || 0),
      0,
    );

    const stats = {
      pending: parcels.filter(
        (p) =>
          [
            'pending',
            'received_at_hub',
            'verified',
            'ready_for_dispatch',
          ].includes(p.status) && p.myRole !== 'destination',
      ).length,
      receivedAtHub: parcels.filter((p) => p.status === 'received_at_hub')
        .length,
      inTransit: parcels.filter((p) =>
        ['dispatched', 'in_transit'].includes(p.status),
      ).length,
      arrivedAtHub: parcels.filter(
        (p) => p.status === 'arrived_at_hub' && p.myRole === 'destination',
      ).length,
      delivered: parcels.filter((p) => p.status === 'delivered').length,
      totalParcels: parcels.length,
      totalEarnings: liveTotalEarnings,
      pendingEarnings: Number(agent.pendingEarnings),
      // Today at this office, Tanzania time (mockup "Leo: 14 zimepokelewa · 11 zimetumwa"):
      // from the custody record - into this office, and out of it. Null if it cannot be read.
      today: await this.officeToday(agent.id),
    };

    return {
      agent: {
        id: agent.id,
        city: agent.city,
        businessName: agent.businessName,
        businessLogoUrl: agent.workspace?.business?.logo || null,
        agentCode: agent.agentCode,
        status: agent.status,
        commissionRate: Number(agent.commissionRate),
        totalEarnings: liveTotalEarnings,
        pendingEarnings: Number(agent.pendingEarnings),
        rating: Number(agent.rating),
        billing: {
          freeOrdersGranted: agent.freeOrdersGranted,
          freeOrdersUsed: agent.freeOrdersUsed,
          freeOrdersRemaining: Math.max(
            0,
            agent.freeOrdersGranted - agent.freeOrdersUsed,
          ),
          paidOrders: agent.paidOrders,
          platformFeePerOrder: Number(agent.platformFeePerOrder),
          totalPlatformFeesCharged: Number(agent.totalPlatformFeesCharged),
          totalPlatformFeesWaived: Number(agent.totalPlatformFeesWaived),
          outstandingBalance: Number(agent.outstandingBalance),
          billingThreshold: Number(agent.billingThreshold),
          billingBlocked:
            Number(agent.outstandingBalance) >= Number(agent.billingThreshold),
          // COD cash currently in this agent's hand, not yet remitted —
          // see SuperAgent.codCashHeld and recordCodCashRemittance().
          codCashHeld: Number(agent.codCashHeld),
        },
      },
      stats,
      parcels,
    };
  }

  /**
   * Complete receiving-hub COD queue. This is deliberately separate from the
   * dashboard's recent-parcel preview (50 rows per side), so older eligible
   * COD parcels cannot disappear behind high-volume office activity.
   */
  async getCodRecipientPickupQueue(
    user: User,
    roleContext: RoleContext,
    limit = 50,
    offset = 0,
  ) {
    const hub = await this.receivingPickupHub(user, roleContext);
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 50)));
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const query = this.parcelRepo.createQueryBuilder('parcel')
      .leftJoinAndSelect('parcel.order', 'codOrder')
      .leftJoin('parcel.destinationSuperAgent', 'destinationOffice')
      .where('destinationOffice.id = :hubId', { hubId: hub.id })
      .andWhere('parcel.status IN (:...statuses)', {
        statuses: [ParcelStatus.ARRIVED_AT_HUB, ParcelStatus.AWAITING_BUYER],
      })
      .andWhere('codOrder.id IS NOT NULL')
      .andWhere('codOrder."paymentMethod" = :paymentMethod', { paymentMethod: OrderPaymentMethod.COD })
      .andWhere('COALESCE(codOrder."codBalanceCollected", FALSE) = FALSE')
      .andWhere('COALESCE(codOrder."codRemainingBalance", 0) > 0')
      .orderBy('parcel."createdAt"', 'ASC')
      .addOrderBy('parcel.id', 'ASC')
      .skip(safeOffset)
      .take(safeLimit);
    const [parcels, total] = await query.getManyAndCount();
    return {
      items: parcels.map(parcel => ({
        id: parcel.id,
        trackingNumber: parcel.trackingNumber,
        status: parcel.status,
        description: parcel.description,
        buyerName: parcel.recipientName,
        buyerPhone: parcel.buyerPhone,
        originCity: parcel.originCity,
        destinationCity: parcel.destinationCity,
        createdAt: parcel.createdAt,
        order: parcel.order ? {
          paymentMethod: parcel.order.paymentMethod,
          codRemainingBalance: Number(parcel.order.codRemainingBalance || 0),
          codBalanceCollected: Boolean(parcel.order.codBalanceCollected),
        } : null,
      })),
      total,
      limit: safeLimit,
      offset: safeOffset,
      hasMore: safeOffset + parcels.length < total,
    };
  }

  /** Complete office parcel history, independent of the dashboard's capped preview. */
  async getOfficeParcelHistory(user: User, roleContext: RoleContext, limit = 50, offset = 0, search = '') {
    const hub = await this.receivingPickupHub(user, roleContext);
    const safeLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 50)));
    const safeOffset = Math.max(0, Math.floor(Number(offset) || 0));
    const term = String(search || '').trim().slice(0, 120);
    const query = this.parcelRepo.createQueryBuilder('parcel')
      .leftJoinAndSelect('parcel.superAgent', 'originOffice')
      .leftJoinAndSelect('parcel.destinationSuperAgent', 'destinationOffice')
      .leftJoinAndSelect('parcel.order', 'linkedOrder')
      .where('(originOffice.id = :hubId OR destinationOffice.id = :hubId)', { hubId: hub.id });
    if (term) {
      query.andWhere('(parcel.trackingNumber ILIKE :term OR parcel."waybillNumber" ILIKE :term OR linkedOrder.trackingNumber ILIKE :term OR parcel.senderName ILIKE :term OR parcel.recipientName ILIKE :term OR parcel.originCity ILIKE :term OR parcel.destinationCity ILIKE :term OR parcel.description ILIKE :term)', { term: `%${term}%` });
    }
    query.orderBy('parcel."createdAt"', 'DESC').addOrderBy('parcel.id', 'DESC')
      .skip(safeOffset).take(safeLimit);
    const [parcels, total] = await query.getManyAndCount();
    return {
      items: parcels.map(parcel => ({
        id: parcel.id,
        trackingNumber: parcel.trackingNumber,
        status: parcel.status,
        createdAt: parcel.createdAt,
        originCity: parcel.originCity,
        destinationCity: parcel.destinationCity,
        senderName: parcel.senderName,
        recipientName: parcel.recipientName,
        description: parcel.description,
        waybillNumber: parcel.waybillNumber ?? null,
        orderId: parcel.order?.id ?? null,
        orderTrackingNumber: parcel.order?.trackingNumber ?? null,
        orderSource: parcel.order?.source ?? null,
        paymentStatus: parcel.order?.paymentStatus ?? null,
        paymentMethod: parcel.order?.paymentMethod ?? null,
        totalAmount: parcel.order?.totalAmount ?? null,
        shippingFeeCollected: parcel.order?.shippingFeeCollected ?? null,
        codRemainingBalance: parcel.order?.codRemainingBalance ?? null,
        codBalanceCollected: parcel.order?.codBalanceCollected ?? null,
        myRole: parcel.superAgent?.id === hub.id
          ? (parcel.destinationSuperAgent?.id === hub.id ? 'both' : 'origin')
          : 'destination',
      })),
      total, limit: safeLimit, offset: safeOffset,
      hasMore: safeOffset + parcels.length < total,
    };
  }

  // ── Revenue / Mapato — real daily/weekly/monthly aggregation ────────────
  // The dashboard's "Muhtasari wa Mwezi" card used to just display
  // agent.totalEarnings (an all-time running total) under a "monthly"
  // label, and "today's" figure was computed client-side by filtering the
  // dashboard's own parcel list — which the backend caps at 50 rows — so
  // both silently became wrong as a hub's volume grew. This computes every
  // figure from the actual parcel records and their real createdAt
  // timestamps, bucketed in Tanzania local time (EAT, UTC+3 year-round —
  // no DST to account for, so a fixed offset is safe here).
  async getRevenueSummary(user: User, roleContext?: RoleContext) {
    // Office users may own multiple Super Agent profiles. Reports must follow
    // the explicitly selected active office, not an ambiguous user-level lookup.
    const agent = roleContext?.roleType === AccountRoleType.SUPER_AGENT
      ? await this.receivingPickupHub(user, roleContext)
      : await this.resolveActingSuperAgent(user.id);
    if (!agent) throw new BadRequestException('Super Agent profile not found');

    const [originParcels, destParcels] = await Promise.all([
      this.parcelRepo.find({ where: { superAgent: { id: agent.id } } }),
      this.parcelRepo.find({ where: { destinationSuperAgent: { id: agent.id } } }),
    ]);
    const byTracking = new Map<string, Parcel>();
    for (const p of [...originParcels, ...destParcels]) {
      if (!p.trackingNumber || byTracking.has(p.trackingNumber)) continue;
      byTracking.set(p.trackingNumber, p);
    }
    const parcels = [...byTracking.values()];

    const TZ_OFFSET_MS = 3 * 60 * 60 * 1000; // Africa/Nairobi & Africa/Dar_es_Salaam are both fixed UTC+3
    const localDateKey = (d: Date) =>
      new Date(d.getTime() + TZ_OFFSET_MS).toISOString().slice(0, 10); // YYYY-MM-DD in local calendar day
    const localMonthKey = (d: Date) => localDateKey(d).slice(0, 7); // YYYY-MM

    const now = new Date();
    const todayKey = localDateKey(now);
    const thisMonthKey = localMonthKey(now);
    const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    const SHIPPED_STATUSES = new Set([
      ParcelStatus.DISPATCHED,
      ParcelStatus.IN_TRANSIT,
      ParcelStatus.TRANSFERRED_HUB,
      ParcelStatus.ARRIVED_AT_HUB,
      ParcelStatus.OUT_FOR_DELIVERY,
    ]);
    const COMPLETED_STATUSES = new Set([
      ParcelStatus.DELIVERED,
      ParcelStatus.SELF_PICKUP,
    ]);

    let today = 0, thisWeek = 0, thisMonth = 0, total = 0;
    let paidOrdersCount = 0, shippedCount = 0, completedCount = 0;
    const byMonth = new Map<string, { revenue: number; orders: number }>();

    for (const p of parcels) {
      const earnings = Number(p.superAgentEarnings || 0);
      total += earnings;
      if (earnings > 0) paidOrdersCount++;
      if (SHIPPED_STATUSES.has(p.status)) shippedCount++;
      if (COMPLETED_STATUSES.has(p.status)) completedCount++;

      if (!p.createdAt) continue;
      const created = new Date(p.createdAt);
      const dKey = localDateKey(created);
      const mKey = localMonthKey(created);
      if (dKey === todayKey) today += earnings;
      if (created >= weekAgo) thisWeek += earnings;
      if (mKey === thisMonthKey) thisMonth += earnings;

      const bucket = byMonth.get(mKey) || { revenue: 0, orders: 0 };
      bucket.revenue += earnings;
      bucket.orders += 1;
      byMonth.set(mKey, bucket);
    }

    const monthly = [...byMonth.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .slice(0, 12)
      .map(([month, v]) => ({
        month,
        orders: v.orders,
        revenue: parseFloat(v.revenue.toFixed(2)),
      }));

    return {
      today: parseFloat(today.toFixed(2)),
      thisWeek: parseFloat(thisWeek.toFixed(2)),
      thisMonth: parseFloat(thisMonth.toFixed(2)),
      total: parseFloat(total.toFixed(2)),
      paidOrdersCount,
      shippedCount,
      completedCount,
      monthly,
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PARCEL OPERATIONS
  // ══════════════════════════════════════════════════════════════════════════

  async dispatchParcel(
    user: User,
    trackingNumber: string,
    dto: {
      // Transport type
      transportType?: string; // 'bus' | 'courier' | 'agent'
      // Bus fields
      busCompany?: string;
      busTicketNumber?: string;
      busDeparture?: string;
      // Courier fields
      courierName?: string;
      courierCost?: number;
      courierCostReceipt?: string;
      courierTrackingRef?: string;
      transportRef?: string; // legacy alias
      // Agent assignment
      localAgentId?: number;
      // Hub-to-hub hand-off — the specific destination Super Agent hub
      // chosen to receive this parcel (optional; overrides city-based
      // auto-assignment from registration time).
      destinationSuperAgentId?: number;
      // Real registered TransportProvider, via an already-created
      // TransportAssignment — the alternative to typing a free-text
      // company name below. Optional and additive: every existing
      // busCompany/courierName-based dispatch keeps working exactly as
      // before if this is omitted.
      transportAssignmentId?: number;
      // Manual transport handoff — driver/vehicle info
      driverName?: string;
      driverPhone?: string;
      vehicleNumber?: string;
      // Structured departure/arrival — separate date+time fields so the
      // receiver SMS can state them precisely, rather than relying on
      // busDeparture's single free-text string.
      departureDate?: string;
      departureTime?: string;
      expectedArrivalDate?: string;
      expectedArrivalTime?: string;
      // Other
      dispatchMode?: string;
      notes?: string;
    },
    roleContext?: RoleContext,
  ) {
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: {
        order: { buyer: true },
        shipment: true,
        superAgent: true,
        destinationSuperAgent: true,
      },
    });
    if (!parcel) throw new NotFoundException('Parcel not found');

    if (!roleContext || roleContext.userId !== user.id ||
        ![AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN].includes(roleContext.roleType)) {
      throw new ForbiddenException('An active hub or admin role is required to dispatch');
    }

    // Ownership check — a Super Agent may only dispatch parcels registered
    // under their own hub; ADMIN can act on any parcel. This did not exist
    // anywhere in the parcel-action code paths before.
    const agent = await this.assertOwnsParcel(user, parcel, roleContext);
    if (roleContext.roleType === AccountRoleType.SUPER_AGENT &&
        (roleContext.profileId !== agent?.id || agent?.status !== SuperAgentStatus.ACTIVE)) {
      throw new ForbiddenException('This is not the active hub for this parcel');
    }
    // A dispatch is a new movement, not an editable tracking label. Check
    // again under the row lock below, since another request can race here.
    const dispatchable = [ParcelStatus.RECEIVED_AT_HUB, ParcelStatus.VERIFIED, ParcelStatus.READY_FOR_DISPATCH];
    if (!dispatchable.includes(parcel.status) || parcel.bulkShipmentId != null) {
      throw new BadRequestException('Parcel must be at the origin hub and outside a bulk shipment before dispatch');
    }
    // Release C (C2): an intercity parcel leaves on real transport — never
    // via a local agent of the sending city, and never with no transport at
    // all (checked on live 2026-10-12: no office had ever done either).
    if (isIntercity(parcel.originCity, parcel.destinationCity)) {
      if (dto.localAgentId) {
        throw new BadRequestException(
          'Kifurushi cha mkoa mwingine hakitumwi kwa wakala wa mtaa. Chagua basi, courier au usafiri uliopangwa.',
        );
      }
      if (!dto.busCompany?.trim() && !dto.courierName?.trim() && !dto.transportAssignmentId) {
        throw new BadRequestException(
          'Weka jina la basi au courier (au chagua usafiri uliopangwa) kabla ya kutuma kifurushi cha mkoa mwingine.',
        );
      }
    }

    const updates: any = {
      status: ParcelStatus.DISPATCHED,
      dispatchTime: new Date(),
    };

    // Bus details
    if (dto.busCompany) updates.busCompany = dto.busCompany;
    if (dto.busTicketNumber) updates.busTicketNumber = dto.busTicketNumber;
    // Structured departure fields, combined into busDeparture's existing
    // free-text column when supplied — takes priority over a manually
    // typed busDeparture string, since it's the more precise input.
    if (dto.departureDate || dto.departureTime) {
      updates.busDeparture = [dto.departureDate, dto.departureTime]
        .filter(Boolean)
        .join(', ');
    } else if (dto.busDeparture) {
      updates.busDeparture = dto.busDeparture;
    }
    // The Super Agent's real, booked arrival estimate is more accurate
    // than expectedArrival's route-based guess computed at registration
    // time — override it here once actually known.
    if (dto.expectedArrivalDate) {
      updates.expectedArrival = dto.expectedArrivalDate;
    }
    // Courier details
    if (dto.courierName) updates.courierName = dto.courierName;
    if (dto.courierTrackingRef)
      updates.courierTrackingRef = dto.courierTrackingRef;
    if (dto.courierCost) updates.courierCost = dto.courierCost;
    if (dto.courierCostReceipt)
      updates.courierCostReceipt = dto.courierCostReceipt;
    if (dto.transportRef) updates.transportRef = dto.transportRef;
    // Manual driver/vehicle details
    if (dto.driverName) updates.driverName = dto.driverName;
    if (dto.driverPhone) updates.driverPhone = dto.driverPhone;
    if (dto.vehicleNumber) updates.vehicleNumber = dto.vehicleNumber;

    // Real registered provider, via a TransportAssignment this super
    // agent already created and had accepted — links the assignment back
    // to this specific parcel (idempotent: only sets it if not already
    // linked) and surfaces the provider's real name as courierName/
    // transportRef purely for display, without touching any legacy field
    // the caller also supplied.
    let linkedProviderName: string | null = null;
    if (dto.transportAssignmentId) {
      const assignment = await this.transportAssignmentRepo.findOne({
        where: { id: dto.transportAssignmentId },
        relations: { provider: true },
      });
      if (!assignment || assignment.assignedById !== user.id ||
          ![AssignmentStatus.ACCEPTED, AssignmentStatus.COLLECTED].includes(assignment.status) ||
          (assignment.parcelRefId != null && assignment.parcelRefId !== parcel.id) ||
          (assignment.parcelId != null && assignment.parcelId !== parcel.id) ||
          (assignment.trackingNumber && assignment.trackingNumber !== trackingNumber) ||
          (assignment.shipmentId != null && assignment.shipmentId !== parcel.shipment?.id)) {
        throw new BadRequestException('Transport assignment is not accepted for this parcel');
      }
      linkedProviderName = assignment.provider?.name || null;
      if (linkedProviderName && !dto.courierName && !dto.busCompany) {
        updates.courierName = linkedProviderName;
      }
      if (!dto.transportRef) {
        updates.transportRef = `TA-${assignment.id}`;
      }
    }

    if (dto.localAgentId) {
      const localAgent = await this.agentRepo.findOne({
        where: { id: dto.localAgentId },
        relations: { user: true },
      });
      if (localAgent) {
        updates.localAgentId = localAgent.user?.id;
        updates.localAgentName = localAgent.fullName;
      }
    }

    // Hub-to-hub hand-off — sending Super Agent picks which destination
    // Super Agent should receive this parcel via bus/courier. Overrides
    // whatever was auto-assigned by city at registration time (or sets it
    // for the first time, if auto-assignment found no match). The receiving
    // agent's own dashboard already surfaces anything with their id here as
    // an "Inakuja" (incoming) parcel — no other wiring needed.
    if (dto.destinationSuperAgentId) {
      const destHub = await this.superAgentRepo.findOne({
        where: { id: dto.destinationSuperAgentId, status: SuperAgentStatus.ACTIVE,
          isTrainingOffice: isTrainingOffice(agent ?? (parcel as any).superAgent) },
      });
      if (!destHub || destHub.city.trim().toLowerCase() !== parcel.destinationCity.trim().toLowerCase()) {
        throw new BadRequestException('Destination hub must be active in the destination city');
      }
      updates.destinationSuperAgent = { id: destHub.id } as any;
      (parcel as any).destinationSuperAgent = destHub;
    }

    // Build human-readable tracking note
    let trackNote = 'Imetumwa';
    if (dto.busCompany) {
      trackNote = `Imetumwa via basi — ${dto.busCompany}`;
      if (dto.busTicketNumber) trackNote += ` — Tiketi: ${dto.busTicketNumber}`;
      if (dto.busDeparture) trackNote += ` — Kuondoka: ${dto.busDeparture}`;
    } else if (dto.courierName) {
      trackNote = `Imetumwa via courier — ${dto.courierName}`;
      if (dto.courierTrackingRef)
        trackNote += ` — Ref: ${dto.courierTrackingRef}`;
    } else if (linkedProviderName) {
      trackNote = `Imetumwa via ${linkedProviderName} (msafirishaji aliyesajiliwa)`;
    } else if (dto.localAgentId) {
      trackNote = `Imepewa wakala wa mtaa kwa uwasilishaji`;
    }
    if ((parcel as any).destinationSuperAgent?.businessName) {
      trackNote += ` — atapokelewa na ${(parcel as any).destinationSuperAgent.businessName}`;
    }

    await this.dataSource.transaction(async manager => {
      await manager.query('SELECT id FROM public.parcel WHERE id = $1 FOR UPDATE', [parcel.id]);
      const current = await manager.getRepository(Parcel).findOne({
        where: { id: parcel.id }, relations: { superAgent: true },
      });
      if (!current || !dispatchable.includes(current.status) || current.bulkShipmentId != null ||
          (roleContext?.roleType !== AccountRoleType.ADMIN && current.superAgent?.id !== agent?.id)) {
        throw new BadRequestException('Parcel has already moved beyond origin dispatch');
      }
      await assertFirstMileComplete(manager, parcel.id); // no dispatch before physical origin-hub receipt
      if (dto.transportAssignmentId) {
        await manager.query('SELECT id FROM public.transport_assignment WHERE id = $1 FOR UPDATE', [dto.transportAssignmentId]);
        const assignment = await manager.getRepository(TransportAssignment).findOne({ where: { id: dto.transportAssignmentId } });
        if (!assignment || assignment.assignedById !== user.id ||
            ![AssignmentStatus.ACCEPTED, AssignmentStatus.COLLECTED].includes(assignment.status) ||
            (assignment.parcelRefId != null && assignment.parcelRefId !== parcel.id) ||
            (assignment.parcelId != null && assignment.parcelId !== parcel.id) ||
            (assignment.trackingNumber && assignment.trackingNumber !== trackingNumber) ||
            (assignment.shipmentId != null && assignment.shipmentId !== parcel.shipment?.id)) {
          throw new BadRequestException('Transport assignment changed before dispatch');
        }
        if (assignment.parcelRefId == null) {
          await manager.getRepository(TransportAssignment).update(assignment.id, {
            parcelRefId: parcel.id, parcelId: parcel.id, trackingNumber: parcel.trackingNumber,
          });
        }
      }
      await manager.getRepository(Parcel).update(parcel.id, updates);
      await manager.getRepository(ParcelTracking).insert({
        parcel, status: ParcelStatus.DISPATCHED, city: agent?.city || '',
        note: trackNote, updatedBy: agent?.businessName || user.name || '',
        handlerPhone: agent?.phone || user.phone || null,
        handlerLocation: agent?.city || null, handlerType: 'super_agent',
      });
    });

    await this.addTrackingEvent(
      parcel,
      ParcelStatus.DISPATCHED,
      agent?.city || '',
      trackNote,
      agent?.businessName || user.name || '',
      {
        phone: agent?.phone || user.phone || undefined,
        location: agent?.city || undefined,
        type: 'super_agent',
      },
      true,
    );

    // SMS #2 — to the RECEIVER only, and only now, at actual handoff to
    // transport. Never fires at registration time, and never goes to the
    // sender — that SMS already fired from createOfflineIntercityOrder().
    // Every line is optional and only appears if the Super Agent actually
    // supplied that detail — never sends an empty field.
    let receiverSmsSent = false;
    const transportName = dto.busCompany || dto.courierName || linkedProviderName;
    const vehicleLine = dto.vehicleNumber ? `Namba ya gari: ${dto.vehicleNumber}` : null;
    const driverLine = dto.driverName
      ? `Dereva: ${dto.driverName}${dto.driverPhone ? ` (${dto.driverPhone})` : ''}`
      : null;
    const referenceLine =
      dto.busTicketNumber || dto.courierTrackingRef || dto.transportRef
        ? `Tiketi/Rejea: ${dto.busTicketNumber || dto.courierTrackingRef || dto.transportRef}`
        : null;
    const departureLine = updates.busDeparture
      ? `Kuondoka: ${updates.busDeparture}`
      : null;
    const arrivalDate = dto.expectedArrivalDate || (parcel as any).expectedArrival;
    const arrivalLine = arrivalDate
      ? `Kufika: ${arrivalDate}${dto.expectedArrivalTime ? `, ${dto.expectedArrivalTime}` : ''}`
      : null;
    const destHubLine = parcel.destinationSuperAgent?.businessName
      ? `Hub ya Kupokea: ${smsSafeName(parcel.destinationSuperAgent.businessName)}`
      : null;
    const destHubAddressLine = parcel.destinationSuperAgent?.address
      ? `Mahali: ${parcel.destinationSuperAgent.address}`
      : null;
    const destHubPhoneLine = parcel.destinationSuperAgent?.phone
      ? `Simu ya ofisi: ${parcel.destinationSuperAgent.phone}`
      : null;
    if (parcel.buyerPhone) {
      try {
        receiverSmsSent = await this.smsService.sendSms(
          parcel.buyerPhone,
          withOfficePhone(`${smsSafeName(agent?.businessName)}\n\n` +
            `Habari ${parcel.recipientName || ''}, kifurushi kutoka kwa ${parcel.senderName || ''} kimeshatumwa kutoka ${parcel.originCity} kwenda ${parcel.destinationCity}.\n\n` +
            `Kifurushi: ${customerParcelNumber(parcel)}\n` +
            [
              transportName ? `Usafiri: ${transportName}` : null,
              vehicleLine,
              driverLine,
              referenceLine,
              departureLine,
              arrivalLine,
              // (no "Njia:" line: the sentence above already says from where to where; SMS cost 2026-11-03)
              destHubLine,
              destHubAddressLine,
              destHubPhoneLine,
            ]
              .filter(Boolean)
              .join('\n') +
            `\n\nFuatilia: ${FRONTEND_URL}/?track=${customerTrackRef(parcel)}\n\n` +
            `Verified by Kentexa`, agent),
        );
      } catch (e: any) {
        console.warn('Receiver shipment SMS failed:', e?.message);
      }
    }

    await this.auditLog
      .record({
        actorId: user.id,
        actorRole: 'super_agent',
        action: 'parcel.shipment_confirmed',
        entityType: 'parcel',
        entityId: parcel.id,
        previousValue: { status: parcel.status },
        newValue: {
          status: ParcelStatus.DISPATCHED,
          busCompany: dto.busCompany || null,
          courierName: dto.courierName || null,
          driverName: dto.driverName || null,
          vehicleNumber: dto.vehicleNumber || null,
          receiverPhone: parcel.buyerPhone,
          receiverSmsSent,
        },
      })
      .catch(() => {});

    return {
      message: 'Parcel dispatched',
      trackingNumber,
      receiverSmsSent,
    };
  }

  // Shared ownership check for the resend actions below — a Super Agent
  // may only act on their own hub's parcels; ADMIN may act on any.
  private async assertOwnsParcel(
    user: User,
    parcel: Parcel,
    roleContext?: RoleContext,
  ) {
    if (!roleContext || roleContext.userId !== user.id) {
      throw new ForbiddenException('An active role context is required');
    }
    // Admin override must come from this caller's active role context.
    if (roleContext.roleType === AccountRoleType.ADMIN) return null;
    if (roleContext.roleType !== AccountRoleType.SUPER_AGENT || !roleContext.profileId) {
      throw new ForbiddenException('An active Super Agent office is required');
    }
    // Resolve the exact active office profile. A user with multiple offices
    // must not be forced through the ambiguous single-office fallback.
    const agent = await this.superAgentRepo.findOne({
      where: {
        id: roleContext.profileId,
        userId: user.id,
        status: SuperAgentStatus.ACTIVE,
      },
    });
    if (!agent || (agent.workspaceId != null && agent.workspaceId !== roleContext.workspaceId) ||
        parcel.superAgent?.id !== agent.id) {
      throw new ForbiddenException(
        'You can only act on parcels registered under your active hub.',
      );
    }
    return agent;
  }

  // Re-open a walk-in receipt after the desk screen was closed or reloaded.
  // Read-only: returns the snapshot saved at intake, never creates a parcel,
  // invoice or charge. The claim secret was never in the snapshot, so it
  // cannot leak here. Only the hub that registered the parcel (or an admin).
  async getParcelReceipt(
    user: User,
    trackingNumber: string,
    roleContext?: RoleContext,
  ) {
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: { order: true, superAgent: true },
    });
    if (!parcel) throw new NotFoundException('Parcel not found');
    await this.assertOwnsParcel(user, parcel, roleContext);
    const snapshot = parcel.order?.offlineReceiptSnapshot as Record<string, any> | null | undefined;
    if (!snapshot) {
      throw new NotFoundException(
        'Hakuna risiti ya kaunta kwa kifurushi hiki (si mzigo wa walk-in).',
      );
    }
    const { shipmentClaim: _never, ...receipt } = snapshot;
    // customerNumber comes from the saved receipt (what was printed), never recomputed.
    return { ...receipt, waybillNumber: parcel.waybillNumber ?? null,
      customerNumber: receipt.customerNumber ?? receipt.receipt?.parcelReference ?? parcel.trackingNumber, reopened: true };
  }

  // "SMS failure must never invalidate a successful transaction... allow
  // retry" — these two re-run the exact same message a second (or third)
  // time without touching parcel status or re-charging/re-counting
  // anything; each attempt gets its own audit-log entry.
  async resendSenderSms(
    user: User,
    trackingNumber: string,
    roleContext?: RoleContext,
  ) {
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: { order: true, superAgent: true },
    });
    if (!parcel) throw new NotFoundException('Parcel not found');
    await this.assertOwnsParcel(user, parcel, roleContext);
    if (!parcel.senderPhone)
      throw new BadRequestException('This parcel has no sender phone on file.');

    const invoice = parcel.order
      ? await this.invoicesService.findByOrderId(parcel.order.id).catch(() => null)
      : null;

    let senderSmsSent = false;
    try {
      senderSmsSent = await this.smsService.sendSms(
        parcel.senderPhone,
        withOfficePhone(`${smsSafeName(parcel.superAgent?.businessName)}\n\n` +
          `Habari ${parcel.senderName || ''}, malipo yako ya TZS ${Number(parcel.actualShippingFee).toLocaleString()} yamepokewa kwa kifurushi ${customerParcelNumber(parcel)}.\n\n` +
          (invoice?.receiptNumber ? `Risiti: ${invoice.receiptNumber}\n\n` : '\n') +
          `Verified by Kentexa`, parcel.superAgent),
      );
    } catch (e: any) {
      console.warn('Resend sender SMS failed:', e?.message);
    }

    await this.auditLog
      .record({
        actorId: user.id,
        actorRole: 'super_agent',
        action: 'parcel.payment_sms_resent',
        entityType: 'parcel',
        entityId: parcel.id,
        newValue: { senderPhone: parcel.senderPhone, senderSmsSent },
      })
      .catch(() => {});

    return { senderSmsSent };
  }

  async resendReceiverSms(
    user: User,
    trackingNumber: string,
    roleContext?: RoleContext,
  ) {
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: { superAgent: true },
    });
    if (!parcel) throw new NotFoundException('Parcel not found');
    await this.assertOwnsParcel(user, parcel, roleContext);
    if (!parcel.buyerPhone)
      throw new BadRequestException('This parcel has no receiver phone on file.');
    if (parcel.status === ParcelStatus.PENDING || parcel.status === ParcelStatus.RECEIVED_AT_HUB) {
      throw new BadRequestException(
        'This parcel has not been dispatched yet — nothing to resend.',
      );
    }

    const transportLine = parcel.busCompany
      ? `Usafiri: ${parcel.busCompany}${parcel.vehicleNumber ? ` (${parcel.vehicleNumber})` : ''}`
      : parcel.courierName
        ? `Usafiri: ${parcel.courierName}`
        : null;
    const referenceLine =
      parcel.busTicketNumber || parcel.courierTrackingRef || parcel.transportRef
        ? `Rejea: ${parcel.busTicketNumber || parcel.courierTrackingRef || parcel.transportRef}`
        : null;

    let receiverSmsSent = false;
    try {
      receiverSmsSent = await this.smsService.sendSms(
        parcel.buyerPhone,
        withOfficePhone(`${smsSafeName(parcel.superAgent?.businessName)}\n\n` +
          `Habari ${parcel.recipientName || ''}, kifurushi kutoka kwa ${parcel.senderName || ''} kimeshatumwa.\n\n` +
          `Kifurushi: ${customerParcelNumber(parcel)}\n` +
          [transportLine, `Njia: ${parcel.originCity} - ${parcel.destinationCity}`, referenceLine]
            .filter(Boolean)
            .join('\n') +
          `\n\nVerified by Kentexa`, parcel.superAgent),
      );
    } catch (e: any) {
      console.warn('Resend receiver SMS failed:', e?.message);
    }

    await this.auditLog
      .record({
        actorId: user.id,
        actorRole: 'super_agent',
        action: 'parcel.shipment_sms_resent',
        entityType: 'parcel',
        entityId: parcel.id,
        newValue: { receiverPhone: parcel.buyerPhone, receiverSmsSent },
      })
      .catch(() => {});

    return { receiverSmsSent };
  }

  // Admin-only — grants a Super Agent's founding-pilot free-order
  // allowance. Additive: repeated calls just set a new total, they don't
  // stack, so re-running this with the same count is a no-op.
  async grantFreeOrders(superAgentId: number, count: number) {
    const agent = await this.superAgentRepo.findOne({
      where: { id: superAgentId },
    });
    if (!agent) throw new NotFoundException('Super Agent not found');
    await this.superAgentRepo.update(superAgentId, {
      freeOrdersGranted: count,
    });
    return {
      superAgentId,
      freeOrdersGranted: count,
      freeOrdersUsed: agent.freeOrdersUsed,
    };
  }

  // Admin-only — records that a Super Agent paid down their outstanding
  // platform-fee balance (cash/mobile money collected outside the online
  // provider pipeline, same operational model as InvoicesService.
  // recordManualPayment()). No Invoice is created here — a billing payment
  // isn't tied to any single order, and Invoice.order is non-nullable — so
  // this writes directly to Payment (order: null is already supported) and
  // reduces the real balance. Rejects overpayment beyond the current debt.
  async recordBillingPayment(
    superAgentId: number,
    params: { amount: number; paymentMethod: string; adminUserId: number },
  ) {
    const agent = await this.superAgentRepo.findOne({
      where: { id: superAgentId },
      relations: { user: true },
    });
    if (!agent) throw new NotFoundException('Super Agent not found');
    const balance = Number(agent.outstandingBalance);
    if (params.amount <= 0)
      throw new BadRequestException('Amount must be greater than zero');
    if (params.amount > balance)
      throw new BadRequestException(
        `Payment (TZS ${params.amount}) exceeds outstanding balance (TZS ${balance})`,
      );

    const payment = await this.paymentRepo.save(
      this.paymentRepo.create({
        order: null,
        user: agent.user || null,
        phone: agent.phone || agent.user?.phone || '',
        amount: params.amount,
        provider: params.paymentMethod || 'admin_manual',
        status: PaymentStatus.SUCCESS,
        metadata: JSON.stringify({
          type: 'super_agent_billing',
          superAgentId: agent.id,
          recordedByAdminId: params.adminUserId,
        }),
      } as any),
    );

    const newBalance = balance - params.amount;
    await this.superAgentRepo.update(superAgentId, {
      outstandingBalance: newBalance,
    });

    await this.auditLog
      .record({
        actorId: params.adminUserId,
        actorRole: 'admin',
        action: 'super_agent.billing_payment_recorded',
        entityType: 'super_agent',
        entityId: agent.id,
        newValue: {
          amount: params.amount,
          paymentMethod: params.paymentMethod,
          balanceBefore: balance,
          balanceAfter: newBalance,
          paymentId: (payment as any).id,
        },
      })
      .catch(() => {});

    return {
      superAgentId,
      amountPaid: params.amount,
      outstandingBalance: newBalance,
      billingBlocked: newBalance >= Number(agent.billingThreshold),
    };
  }

  // Records that a Super Agent has physically remitted COD cash they were
  // holding after collecting it at delivery — see codCashHeld's own
  // comment on the entity, and updateParcelStatus()'s COD-collection
  // block where that liability is created. Mirrors recordBillingPayment()
  // exactly (same Payment-row + audit-log pattern) since that's this
  // codebase's one existing template for "an agent settled a cash debt
  // outside the app, admin records it" — deliberately not a second,
  // different mechanism. Kentexa's Wallet already credited the seller at
  // collection time (same trust model as every other manually-recorded
  // payment in this codebase); this only reconciles the agent's own
  // physical liability, not the seller's payout.
  async recordCodCashRemittance(
    superAgentId: number,
    params: {
      amount: number;
      paymentMethod: string;
      reference?: string;
      adminUserId: number;
    },
  ) {
    const amount = Number(params.amount);
    if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) {
      throw new BadRequestException('Amount must be a positive value with at most two decimal places');
    }
    const paymentMethod = String(params.paymentMethod || '').trim();
    if (!paymentMethod) throw new BadRequestException('Payment method is required');
    const reference = String(params.reference || '').trim() || null;

    // Lock the office row before reading its liability. Every concurrent
    // remittance for this office serializes here, and payment + balance
    // reduction commit or roll back together.
    const result = await this.dataSource.transaction(async (manager) => {
      const rows = await manager.query(
        'SELECT id, "codCashHeld" FROM public.super_agent WHERE id = $1 FOR UPDATE',
        [superAgentId],
      );
      if (!rows[0]) throw new NotFoundException('Super Agent not found');

      const agent = await manager.getRepository(SuperAgent).findOne({
        where: { id: superAgentId },
        relations: { user: true },
      });
      if (!agent) throw new NotFoundException('Super Agent not found');
      const held = Number(rows[0].codCashHeld || 0);
      if (amount > held) {
        throw new ConflictException(
          `Payment (TZS ${amount}) exceeds COD cash held (TZS ${held}); refresh the balance before retrying`,
        );
      }

      const payment = await manager.getRepository(Payment).save(
        manager.getRepository(Payment).create({
          order: null,
          user: agent.user || null,
          phone: agent.phone || agent.user?.phone || '',
          amount,
          provider: paymentMethod,
          status: PaymentStatus.SUCCESS,
          metadata: JSON.stringify({
            type: 'super_agent_cod_remittance',
            superAgentId: agent.id,
            reference,
            recordedByAdminId: params.adminUserId,
          }),
        } as any),
      );

      const newHeld = Math.round((held - amount) * 100) / 100;
      await manager.query(
        'UPDATE public.super_agent SET "codCashHeld" = $1 WHERE id = $2',
        [newHeld, superAgentId],
      );
      return { agent, held, newHeld, paymentId: (payment as any).id };
    });

    // Audit only after the financial transaction commits. Audit failure
    // must not roll back or misrepresent a completed cash remittance.
    await this.auditLog
      .record({
        actorId: params.adminUserId,
        actorRole: 'admin',
        action: 'super_agent.cod_cash_remitted',
        entityType: 'super_agent',
        entityId: result.agent.id,
        newValue: {
          amount,
          paymentMethod,
          reference,
          codCashHeldBefore: result.held,
          codCashHeldAfter: result.newHeld,
          paymentId: result.paymentId,
        },
      })
      .catch(() => {});

    return {
      superAgentId,
      amountRemitted: amount,
      codCashHeld: result.newHeld,
      paymentId: result.paymentId,
    };
  }

  // Admin-only — grants a Seller's free-order allowance for manual
  // shipments (createSellerShipment). Additive: repeated calls just set a
  // new total, matching grantFreeOrders()'s SuperAgent behavior.
  async grantSellerFreeOrders(sellerProfileId: number, count: number) {
    const profile = await this.sellerProfileRepo.findOne({
      where: { id: sellerProfileId },
    });
    if (!profile) throw new NotFoundException('Seller profile not found');
    await this.sellerProfileRepo.update(sellerProfileId, {
      freeOrdersGranted: count,
    });
    return {
      sellerProfileId,
      freeOrdersGranted: count,
      freeOrdersUsed: profile.freeOrdersUsed,
    };
  }

  // Admin-only — records that a Seller paid down their outstanding manual-
  // shipment platform-fee balance. Mirrors recordBillingPayment() exactly.
  async recordSellerBillingPayment(
    sellerProfileId: number,
    params: { amount: number; paymentMethod: string; adminUserId: number },
  ) {
    const profile = await this.sellerProfileRepo.findOne({
      where: { id: sellerProfileId },
      relations: { user: true },
    });
    if (!profile) throw new NotFoundException('Seller profile not found');
    const balance = Number(profile.outstandingBalance);
    if (params.amount <= 0)
      throw new BadRequestException('Amount must be greater than zero');
    if (params.amount > balance)
      throw new BadRequestException(
        `Payment (TZS ${params.amount}) exceeds outstanding balance (TZS ${balance})`,
      );

    const payment = await this.paymentRepo.save(
      this.paymentRepo.create({
        order: null,
        user: profile.user || null,
        phone: profile.phone || profile.user?.phone || '',
        amount: params.amount,
        provider: params.paymentMethod || 'admin_manual',
        status: PaymentStatus.SUCCESS,
        metadata: JSON.stringify({
          type: 'seller_shipment_billing',
          sellerProfileId: profile.id,
          recordedByAdminId: params.adminUserId,
        }),
      } as any),
    );

    const newBalance = balance - params.amount;
    await this.sellerProfileRepo.update(sellerProfileId, {
      outstandingBalance: newBalance,
    });

    await this.auditLog
      .record({
        actorId: params.adminUserId,
        actorRole: 'admin',
        action: 'seller.billing_payment_recorded',
        entityType: 'seller_profile',
        entityId: profile.id,
        newValue: {
          amount: params.amount,
          paymentMethod: params.paymentMethod,
          balanceBefore: balance,
          balanceAfter: newBalance,
          paymentId: (payment as any).id,
        },
      })
      .catch(() => {});

    return {
      sellerProfileId,
      amountPaid: params.amount,
      outstandingBalance: newBalance,
      billingBlocked: newBalance >= Number(profile.billingThreshold),
    };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // LOCAL AGENT — last-mile delivery
  // ══════════════════════════════════════════════════════════════════════════

  async getIncomingParcels(city: string) {
    // Destination delivery work is assigned by the recipient, never by an
    // open city-wide queue that would disclose recipient contact details.
    throw new ConflictException('Recipient-selected delivery assignments only');
  }

  async getMyDeliveries(userId: string) {
    return this.parcelRepo.find({
      where: { localAgentId: userId },
      relations: { order: { product: true, buyer: true } },
      order: { claimedAt: 'DESC' } as any,
    });
  }

  async claimParcel(user: User, trackingNumber: string) {
    // Recipient selection is the authority for assigning a destination Agent.
    // The old open claim could race with that choice and expose recipient data.
    throw new ConflictException('Recipient must select the delivery Agent');
  }

  private async lockedAgentHandoffParcel(manager: any, trackingNumber: string): Promise<Parcel> {
    const rows = await manager.query('SELECT id FROM public.parcel WHERE "trackingNumber"=$1 FOR UPDATE', [trackingNumber]);
    if (!rows[0]) throw new NotFoundException('Parcel not found');
    const parcel: Parcel | null = await manager.getRepository(Parcel).findOne({
      where: { id: rows[0].id }, relations: { destinationSuperAgent: true },
    });
    if (!parcel || ![ParcelStatus.ARRIVED_AT_HUB, ParcelStatus.AWAITING_BUYER].includes(parcel.status) ||
        parcel.buyerRequestedDelivery !== true || !parcel.localAgentId ||
        !parcel.destinationSuperAgent?.id) {
      throw new ConflictException('Parcel is not awaiting a verified local-agent handoff');
    }
    await this.assertJourneyTerminalAuthority(manager, parcel, 'last_mile', Number(parcel.localAgentId));
    const latest = await manager.getRepository(ParcelCustodyEvent).findOne({
      where: { parcelId: parcel.id }, order: { recordedAt: 'DESC', id: 'DESC' },
    });
    if (!latest || latest.eventKind !== 'destination_hub_received' ||
        latest.toCustodianType !== 'super_agent' || latest.toCustodianId !== parcel.destinationSuperAgent.id) {
      throw new ConflictException('Receiving hub custody is not verified');
    }
    return parcel;
  }

  /** Hub hands the short-lived secret to the selected Agent in person. */
  async issueAgentHandoffCode(user: User, trackingNumber: string, roleContext: RoleContext) {
    if (roleContext?.roleType !== AccountRoleType.SUPER_AGENT || roleContext.userId !== user.id) {
      throw new ForbiddenException('Only the receiving hub can prepare an Agent handoff');
    }
    const hub = await this.superAgentRepo.findOne({ where: {
      id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE,
    } });
    if (!hub || (hub.workspaceId != null && hub.workspaceId !== roleContext.workspaceId)) {
      throw new ForbiddenException('An active receiving hub is required');
    }
    const code = String(randomInt(100000, 1000000));
    const salt = randomBytes(16).toString('hex');
    const now = new Date();
    await this.dataSource.transaction(async manager => {
      const parcel = await this.lockedAgentHandoffParcel(manager, trackingNumber);
      await this.assertJourneyTerminalAuthority(manager, parcel, 'customer_pickup');
    if (parcel.destinationSuperAgent?.id !== hub.id) {
        throw new ForbiddenException('Only the holding hub can prepare this handoff');
      }
      const [challenge] = await manager.query(`SELECT "agentHandoffCodeIssuedAt" FROM public.parcel WHERE id=$1`, [parcel.id]);
      if (challenge?.agentHandoffCodeIssuedAt &&
          now.getTime() - new Date(challenge.agentHandoffCodeIssuedAt).getTime() < 60_000) {
        throw new ConflictException('Wait before issuing another Agent handoff code');
      }
      const agentUserId = Number(parcel.localAgentId);
      if (!Number.isSafeInteger(agentUserId) || agentUserId <= 0) {
        throw new ConflictException('Assigned Agent identity is unavailable');
      }
      await manager.getRepository(Parcel).update(parcel.id, {
        agentHandoffCodeHash: `${salt}:${scryptSync(`${code}:${parcel.id}:${agentUserId}`, salt, 32).toString('hex')}`,
        agentHandoffCodeIssuedAt: now, agentHandoffCodeExpiresAt: new Date(now.getTime() + 10 * 60_000),
        agentHandoffAgentUserId: agentUserId, agentHandoffHubId: hub.id, agentHandoffAttempts: 0,
      });
    });
    return { trackingNumber, code, expiresInSeconds: 600 };
  }

  /** The assigned Agent acknowledges physical receipt using the hub's code. */
  async confirmAgentHandoff(user: User, trackingNumber: string, code: string, roleContext: RoleContext) {
    if (!/^\d{6}$/.test(code || '')) throw new BadRequestException('Enter the six-digit hub handoff code');
    if (roleContext?.roleType !== AccountRoleType.AGENT || roleContext.userId !== user.id) {
      throw new ForbiddenException('Only the selected Agent can confirm receipt');
    }
    const agent = await this.agentRepo.findOne({ where: {
      id: roleContext.profileId, user: { id: user.id }, status: AgentStatus.APPROVED,
    } });
    if (!agent) throw new ForbiddenException('An approved Agent is required');
    const outcome = await this.dataSource.transaction(async manager => {
      const parcel = await this.lockedAgentHandoffParcel(manager, trackingNumber);
      if (parcel.localAgentId !== String(user.id)) {
        throw new ForbiddenException('This Parcel is assigned to another Agent');
      }
      const [challenge] = await manager.query(`SELECT "agentHandoffCodeHash", "agentHandoffCodeExpiresAt",
        "agentHandoffAgentUserId", "agentHandoffHubId", "agentHandoffAttempts" FROM public.parcel WHERE id=$1`, [parcel.id]);
      if (!challenge?.agentHandoffCodeHash || !challenge.agentHandoffCodeExpiresAt ||
          new Date(challenge.agentHandoffCodeExpiresAt).getTime() <= Date.now() ||
          challenge.agentHandoffAttempts >= 5 || challenge.agentHandoffAgentUserId !== user.id ||
          challenge.agentHandoffHubId !== parcel.destinationSuperAgent?.id) {
        throw new ConflictException('Agent handoff code is expired or unavailable');
      }
      const [salt, expected] = challenge.agentHandoffCodeHash.split(':');
      const valid = salt && expected?.length === 64 && timingSafeEqual(Buffer.from(expected, 'hex'),
        scryptSync(`${code}:${parcel.id}:${user.id}`, salt, 32));
      if (!valid) {
        await manager.getRepository(Parcel).update(parcel.id, {
          agentHandoffAttempts: challenge.agentHandoffAttempts + 1,
        });
        return { invalid: true };
      }
      const hub = parcel.destinationSuperAgent!;
      await manager.getRepository(ParcelCustodyEvent).insert({
        parcelId: parcel.id, eventKind: 'destination_agent_received',
        operationKey: `destination-agent-received:${user.id}`,
        fromCustodianType: 'super_agent', fromCustodianId: hub.id,
        toCustodianType: 'local_agent', toCustodianId: user.id,
        actorSource: 'account_role', actorUserId: user.id,
        actorAccountRoleId: roleContext.accountRoleId, actorRoleType: roleContext.roleType,
        actorWorkspaceId: roleContext.workspaceId ?? null, actorProviderId: null,
        hubId: hub.id, assignmentId: null,
        evidenceRef: `hub-code:${createHash('sha256').update(challenge.agentHandoffCodeHash).digest('hex')}`,
      });
      await manager.getRepository(Parcel).update(parcel.id, {
        status: ParcelStatus.OUT_FOR_DELIVERY, agentHandoffCodeHash: null,
        agentHandoffCodeExpiresAt: null, agentHandoffCodeIssuedAt: null,
        agentHandoffAgentUserId: null, agentHandoffHubId: null, agentHandoffAttempts: 0,
      });
      await manager.getRepository(ParcelTracking).insert({
        parcel, status: ParcelStatus.OUT_FOR_DELIVERY, city: hub.city,
        note: 'Assigned Agent confirmed physical receipt from destination hub',
        updatedBy: agent.fullName || user.name, handlerType: 'local_agent',
      });
      return { invalid: false };
    });
    if (outcome.invalid) throw new BadRequestException('Incorrect hub handoff code');
    return { trackingNumber, message: 'Agent receipt recorded' };
  }

  async updateMyDeliveryStatus(
    user: User,
    trackingNumber: string,
    status: ParcelStatus,
    note?: string,
  ) {
    // The legacy generic endpoint carried no recipient evidence, wrote status
    // ahead of tracking, and allowed arbitrary status transitions. It remains
    // as an explicit rejection for older clients.
    throw new ConflictException('Use the recipient delivery confirmation flow');
  }

  private async lockedAgentDeliveryParcel(
    manager: any, trackingNumber: string, user: User,
    allowCod = false, allowOrderCompletionInTransaction = false,
  ): Promise<Parcel> {
    const [lookup] = await manager.query('SELECT id,"orderId" FROM public.parcel WHERE "trackingNumber"=$1', [trackingNumber]);
    if (!lookup) throw new NotFoundException('Parcel not found');
    if (lookup.orderId) await manager.query('SELECT id FROM public."order" WHERE id=$1 FOR UPDATE', [lookup.orderId]);
    await manager.query('SELECT id FROM public.parcel WHERE id=$1 FOR UPDATE', [lookup.id]);
    const parcel: Parcel | null = await manager.getRepository(Parcel).findOne({
      where: { id: lookup.id }, relations: { order: { buyer: true, seller: true }, shipment: true },
    });
    if (!parcel || parcel.trackingNumber !== trackingNumber || parcel.localAgentId !== String(user.id) ||
        parcel.buyerRequestedDelivery !== true || parcel.status !== ParcelStatus.OUT_FOR_DELIVERY ||
        parcel.shipment?.status === ShipmentStatus.CANCELLED) {
      throw new ConflictException('Parcel is not awaiting this Agent delivery');
    }
    const latest = await manager.getRepository(ParcelCustodyEvent).findOne({
      where: { parcelId: parcel.id }, order: { recordedAt: 'DESC', id: 'DESC' },
    });
    if (!latest || latest.eventKind !== 'destination_agent_received' ||
        latest.toCustodianType !== 'local_agent' || latest.toCustodianId !== user.id) {
      throw new ConflictException('Verified Agent custody is required');
    }
    // COD needs its own cash holder and seller-release transaction.
    if (parcel.order?.paymentMethod === OrderPaymentMethod.COD && !allowCod) {
      throw new ConflictException('COD Agent delivery requires verified collection and settlement');
    }
    if (!allowOrderCompletionInTransaction &&
        (parcel.order?.status === OrderStatus.DELIVERED || parcel.order?.status === OrderStatus.COMPLETED)) {
      throw new ConflictException('Order is already terminal');
    }
    if (allowCod && parcel.order?.paymentMethod === OrderPaymentMethod.COD &&
        !allowOrderCompletionInTransaction &&
        (parcel.order.codBalanceCollected || parcel.order.escrowStatus === 'released')) {
      throw new ConflictException('COD balance is already settled or unavailable');
    }
    await this.assertPickupPayment(parcel, allowCod);
    return parcel;
  }

  private async deliveryAgent(user: User, roleContext: RoleContext): Promise<Agent> {
    if (roleContext?.roleType !== AccountRoleType.AGENT || roleContext.userId !== user.id) {
      throw new ForbiddenException('Active Agent context required');
    }
    const agent = await this.agentRepo.findOne({ where: {
      id: roleContext.profileId, user: { id: user.id }, status: AgentStatus.APPROVED,
    } });
    if (!agent) throw new ForbiddenException('Approved Agent profile required');
    return agent;
  }

  /** Send a one-use code to the recipient, never to the carrying Agent. */
  async issueAgentDeliveryCode(user: User, trackingNumber: string, roleContext: RoleContext) {
    await this.deliveryAgent(user, roleContext);
    const code = String(randomInt(100000, 1000000));
    const salt = randomBytes(16).toString('hex');
    const now = new Date();
    const { id, hash, phone, number } = await this.dataSource.transaction(async manager => {
      const parcel = await this.lockedAgentDeliveryParcel(manager, trackingNumber, user, true);
      const phone = parcel.buyerPhone;
      if (!phone) throw new ConflictException('Recipient contact number is missing');
      const [prior] = await manager.query('SELECT "agentDeliveryCodeIssuedAt" FROM public.parcel WHERE id=$1', [parcel.id]);
      if (prior?.agentDeliveryCodeIssuedAt &&
          now.getTime() - new Date(prior.agentDeliveryCodeIssuedAt).getTime() < 60_000) {
        throw new ConflictException('Wait before sending another delivery code');
      }
      const hash = `${salt}:${scryptSync(`${code}:${parcel.id}:${user.id}:${phone}`, salt, 32).toString('hex')}`;
      await manager.getRepository(Parcel).update(parcel.id, {
        agentDeliveryCodeHash: hash, agentDeliveryCodeIssuedAt: now,
        agentDeliveryCodeExpiresAt: new Date(now.getTime() + 10 * 60_000),
        agentDeliveryAgentUserId: user.id, agentDeliveryRecipientPhone: phone,
        agentDeliveryAttempts: 0,
      });
      return { id: parcel.id, hash, phone, number: customerParcelNumber(parcel) };
    });
    const sent = await this.smsService.sendSms(phone,
      `KenteXa: Namba ya kupokea kifurushi ${number} ni ${code}. Inaisha dakika 10. Mpe wakala wakati unapokea kifurushi.`, true).catch(() => false);
    if (!sent) {
      await this.parcelRepo.createQueryBuilder().update(Parcel).set({
        agentDeliveryCodeHash: null, agentDeliveryCodeIssuedAt: null,
        agentDeliveryCodeExpiresAt: null, agentDeliveryAgentUserId: null,
        agentDeliveryRecipientPhone: null, agentDeliveryAttempts: 0,
      }).where('id = :id AND "agentDeliveryCodeHash" = :hash', { id, hash }).execute();
      throw new ConflictException('Delivery code could not be sent; retry');
    }
    return { trackingNumber, message: 'Delivery code sent to recipient' };
  }

  /** Complete non-COD last-mile custody with recipient-held evidence. */
  async confirmAgentDelivery(user: User, trackingNumber: string, code: string, roleContext: RoleContext) {
    if (!/^\d{6}$/.test(code || '')) throw new BadRequestException('Enter the six-digit recipient code');
    const agent = await this.deliveryAgent(user, roleContext);
    const result = await this.dataSource.transaction(async manager => {
      const parcel = await this.lockedAgentDeliveryParcel(manager, trackingNumber, user);
      const [challenge] = await manager.query(`SELECT "agentDeliveryCodeHash", "agentDeliveryCodeExpiresAt",
        "agentDeliveryAgentUserId", "agentDeliveryRecipientPhone", "agentDeliveryAttempts"
        FROM public.parcel WHERE id=$1`, [parcel.id]);
      if (!challenge?.agentDeliveryCodeHash || !challenge.agentDeliveryCodeExpiresAt ||
          new Date(challenge.agentDeliveryCodeExpiresAt).getTime() <= Date.now() ||
          challenge.agentDeliveryAttempts >= 5 || challenge.agentDeliveryAgentUserId !== user.id ||
          !parcel.buyerPhone || challenge.agentDeliveryRecipientPhone !== parcel.buyerPhone) {
        throw new ConflictException('Recipient delivery code is expired or unavailable');
      }
      const [salt, expected] = challenge.agentDeliveryCodeHash.split(':');
      const valid = salt && expected?.length === 64 && timingSafeEqual(Buffer.from(expected, 'hex'),
        scryptSync(`${code}:${parcel.id}:${user.id}:${parcel.buyerPhone}`, salt, 32));
      if (!valid) {
        await manager.getRepository(Parcel).update(parcel.id, {
          agentDeliveryAttempts: challenge.agentDeliveryAttempts + 1,
        });
        return { invalid: true };
      }
      const now = new Date();
      await manager.getRepository(ParcelCustodyEvent).insert({
        parcelId: parcel.id, eventKind: 'recipient_agent_delivery',
        operationKey: `recipient-agent-delivery:${user.id}`,
        fromCustodianType: 'local_agent', fromCustodianId: user.id,
        toCustodianType: 'recipient_contact', toCustodianId: null,
        actorSource: 'account_role', actorUserId: user.id,
        actorAccountRoleId: roleContext.accountRoleId, actorRoleType: roleContext.roleType,
        actorWorkspaceId: roleContext.workspaceId ?? null, actorProviderId: null,
        hubId: null, assignmentId: null,
        evidenceRef: `sms-challenge:${createHash('sha256').update(challenge.agentDeliveryCodeHash).digest('hex')}`,
      });
      await manager.getRepository(Parcel).update(parcel.id, {
        status: ParcelStatus.DELIVERED, deliveredTime: now, buyerConfirmed: true,
        agentDeliveryCodeHash: null, agentDeliveryCodeExpiresAt: null,
        agentDeliveryCodeIssuedAt: null, agentDeliveryAgentUserId: null,
        agentDeliveryRecipientPhone: null, agentDeliveryAttempts: 0,
      });
      if (parcel.order?.id) await manager.getRepository(Order).update(parcel.order.id, {
        status: OrderStatus.DELIVERED, deliveredAt: now,
      });
      if (parcel.order?.id) await settleOrderOnDelivery(manager, parcel.order.id, now);
      // Gate 3: the Shipment is never set by hand -- it is derived from the
      // custody event and Parcel status just written (shipment-projection.ts).
      if (parcel.shipment?.id) await projectShipment(manager, parcel.shipment.id);
      await manager.getRepository(ParcelTracking).insert({
        parcel, status: ParcelStatus.DELIVERED, city: parcel.destinationCity,
        note: 'Recipient code confirmed delivery from assigned Agent',
        updatedBy: agent.fullName || user.name, handlerType: 'local_agent',
      });
      await manager.getRepository(Agent).increment({ id: agent.id }, 'totalDeliveriesCompleted', 1);
      const commission = Number(agent.deliveryCommission || 0);
      if (Number.isFinite(commission) && commission > 0) {
        await manager.getRepository(Agent).increment({ id: agent.id }, 'totalEarningsDeliveries', commission);
        await manager.getRepository(Agent).increment({ id: agent.id }, 'totalEarnings', commission);
      }
      return { invalid: false };
    });
    if (result.invalid) throw new BadRequestException('Incorrect recipient delivery code');
    return { trackingNumber, message: 'Recipient delivery confirmed' };
  }

  /** Recipient proof and Agent-held COD cash are one durable delivery transaction. */
  async confirmCodAgentDelivery(
    user: User, trackingNumber: string, code: string, collectedAmount: number, roleContext: RoleContext,
  ) {
    if (!/^\d{6}$/.test(code || '')) throw new BadRequestException('Enter the six-digit recipient code');
    if (!Number.isFinite(collectedAmount) || collectedAmount < 0) {
      throw new BadRequestException('Enter the COD balance actually collected');
    }
    const agent = await this.deliveryAgent(user, roleContext);

    const validate = async (manager: any, completing = false) => {
      const parcel = await this.lockedAgentDeliveryParcel(manager, trackingNumber, user, true, completing);
      if (!parcel.order || parcel.order.paymentMethod !== OrderPaymentMethod.COD) {
        throw new ConflictException('This parcel does not have a COD order');
      }
      const [challenge] = await manager.query(`SELECT "agentDeliveryCodeHash", "agentDeliveryCodeExpiresAt",
        "agentDeliveryAgentUserId", "agentDeliveryRecipientPhone", "agentDeliveryAttempts"
        FROM public.parcel WHERE id=$1`, [parcel.id]);
      if (!challenge?.agentDeliveryCodeHash || !challenge.agentDeliveryCodeExpiresAt ||
          new Date(challenge.agentDeliveryCodeExpiresAt).getTime() <= Date.now() ||
          challenge.agentDeliveryAttempts >= 5 || challenge.agentDeliveryAgentUserId !== user.id ||
          !parcel.buyerPhone || challenge.agentDeliveryRecipientPhone !== parcel.buyerPhone) {
        throw new ConflictException('Recipient delivery code is expired or unavailable');
      }
      const [salt, expected] = challenge.agentDeliveryCodeHash.split(':');
      const valid = salt && expected?.length === 64 && timingSafeEqual(Buffer.from(expected, 'hex'),
        scryptSync(`${code}:${parcel.id}:${user.id}:${parcel.buyerPhone}`, salt, 32));
      if (!valid) return { invalid: true as const, parcel, challenge };
      const expectedAmount = Number(parcel.order!.codRemainingBalance || 0);
      if (!Number.isFinite(expectedAmount) ||
          Math.round(expectedAmount * 100) !== Math.round(collectedAmount * 100)) {
        throw new ConflictException(`Expected COD balance is TZS ${expectedAmount.toLocaleString()}`);
      }
      return { invalid: false as const, parcel, challenge, expectedAmount };
    };

    // Persist a wrong attempt independently; release failures roll back all
    // financial and custody writes while leaving the recipient's code usable.
    const preflight = await this.dataSource.transaction(async manager => {
      const result = await validate(manager);
      if (result.invalid) {
        await manager.getRepository(Parcel).update(result.parcel.id, {
          agentDeliveryAttempts: result.challenge.agentDeliveryAttempts + 1,
        });
      }
      return result;
    });
    if (preflight.invalid) throw new BadRequestException('Incorrect recipient delivery code');
    const order = preflight.parcel.order!;
    const expectedAmount = preflight.expectedAmount!;
    // The ONE COD split, shared with the boda rider path (agent-cod-settlement.ts).
    const { handlingFee, kentexaShare } = agentCodSplit(expectedAmount);
    const manual = order.source === OrderSource.SELLER_SHIPMENT;
    const sellerNet = Math.round((Number(order.sellerAmount || 0) - handlingFee) * 100) / 100;
    if (!manual && sellerNet < 0) throw new ConflictException('COD proceeds cannot cover the handling fee');
    const cashLiability = manual ? kentexaShare : expectedAmount;
    const now = new Date();
    const companion = codCollectedOrderUpdate(agent.id, now);

    const complete = async (manager: any) => {
      const result = await validate(manager, true);
      const parcel = result.parcel;
      if (result.invalid || !parcel.order || parcel.id !== preflight.parcel.id ||
          parcel.order.id !== order.id || parcel.order.source !== order.source ||
          parcel.order.paymentMethod !== order.paymentMethod ||
          parcel.order.seller?.id !== order.seller?.id ||
          parcel.order.workspaceId !== order.workspaceId ||
          Number(parcel.order.totalAmount || 0) !== Number(order.totalAmount || 0) ||
          Number(parcel.order.codUpfrontAmount || 0) !== Number(order.codUpfrontAmount || 0) ||
          Number(parcel.order.codRemainingBalance || 0) !== expectedAmount ||
          Number(parcel.order.sellerAmount || 0) !== Number(order.sellerAmount || 0)) {
        throw new ConflictException('COD Agent handover changed; request a new code');
      }
      const custody = await manager.getRepository(ParcelCustodyEvent).insert({
        parcelId: parcel.id, eventKind: 'recipient_agent_delivery',
        operationKey: `recipient-agent-delivery:${user.id}`,
        fromCustodianType: 'local_agent', fromCustodianId: user.id,
        toCustodianType: 'recipient_contact', toCustodianId: null,
        actorSource: 'account_role', actorUserId: user.id,
        actorAccountRoleId: roleContext.accountRoleId, actorRoleType: roleContext.roleType,
        actorWorkspaceId: roleContext.workspaceId ?? null, actorProviderId: null,
        hubId: null, assignmentId: null,
        evidenceRef: `sms-challenge:${createHash('sha256').update(result.challenge.agentDeliveryCodeHash).digest('hex')}`,
      });
      const eventId = custody.identifiers[0]?.id;
      if (!eventId) throw new ConflictException('Recipient custody event was not recorded');
      await manager.getRepository(Parcel).update(parcel.id, {
        status: ParcelStatus.DELIVERED, deliveredTime: now, buyerConfirmed: true,
        agentDeliveryCodeHash: null, agentDeliveryCodeExpiresAt: null,
        agentDeliveryCodeIssuedAt: null, agentDeliveryAgentUserId: null,
        agentDeliveryRecipientPhone: null, agentDeliveryAttempts: 0,
      });
      // Gate 3: the Shipment is never set by hand -- it is derived from the
      // custody event and Parcel status just written (shipment-projection.ts).
      if (parcel.shipment?.id) await projectShipment(manager, parcel.shipment.id);
      await manager.getRepository(ParcelTracking).insert({
        parcel, status: ParcelStatus.DELIVERED, city: parcel.destinationCity,
        note: 'Recipient code confirmed Agent COD delivery',
        updatedBy: agent.fullName || user.name, handlerType: 'local_agent',
      });
      // The collection record, the Agent's earnings and the receipt: the ONE shared COD
      // settlement, also used by the boda rider path. The Order update stays below
      // (manual) or in the release service (marketplace), exactly as before.
      await settleManualAgentCod(manager, {
        order: { id: order.id, source: order.source, totalAmount: order.totalAmount },
        parcelId: parcel.id, custodyEventId: Number(eventId),
        agent: { id: agent.id, deliveryCommission: agent.deliveryCommission },
        expectedAmount, cashLiability, updateOrder: false, assertNotCollected: false,
        recordInvoice: (m) => this.invoicesService.recordCodBalanceCollected(order, Number(order.totalAmount || 0), m),
      });
    };

    if (manual) {
      await this.dataSource.transaction(async manager => {
        const [row] = await manager.query('SELECT "codBalanceCollected" FROM public."order" WHERE id=$1 FOR UPDATE', [order.id]);
        if (!row || row.codBalanceCollected) throw new ConflictException('COD balance already collected');
        await complete(manager);
        await manager.getRepository(Order).update(order.id, companion);
        // The seller's own sale is paid and handed over: completed, not left delivered.
        await settleOrderOnDelivery(manager, order.id, now);
      });
    } else {
      await this.orderRelease.releaseSellerProceeds({
        orderId: order.id, source: 'COD_DELIVERY', amount: sellerNet,
        orderUpdate: companion,
        preflightInTransaction: async manager => {
          const result = await validate(manager);
          if (result.invalid || result.parcel.id !== preflight.parcel.id ||
              result.parcel.order?.id !== order.id) {
            throw new ConflictException('COD Agent handover changed; request a new code');
          }
        },
        completeInTransaction: complete,
      });
    }
    return { trackingNumber, message: 'Agent COD recipient delivery confirmed' };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // BULK SHIPMENTS
  // ══════════════════════════════════════════════════════════════════════════

  // Parcels this agent can fold into a NEW consolidated shipment — their
  // own hub's parcels that have actually arrived/been verified but aren't
  // dispatched or already part of another bulk shipment yet. Backs the
  // "select which orders go in this box" step of the consolidated-shipment
  // UI — without it a Super Agent would have to already know every
  // tracking number by heart.
  async getBulkShipmentCandidates(user: User, destinationCity?: string, roleContext?: RoleContext) {
    const agent = roleContext?.roleType === AccountRoleType.SUPER_AGENT && roleContext.userId === user.id
      ? await this.superAgentRepo.findOne({ where: { id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE } })
      : await this.resolveActingSuperAgent(user.id);
    if (!agent || (roleContext?.roleType === AccountRoleType.SUPER_AGENT && agent.workspaceId != null && agent.workspaceId !== roleContext.workspaceId)) {
      throw new BadRequestException('Active Super Agent profile not found');
    }

    const where: any = {
      superAgent: { id: agent.id },
      bulkShipmentId: IsNull(),
      status: In([
        ParcelStatus.RECEIVED_AT_HUB,
        ParcelStatus.VERIFIED,
        ParcelStatus.READY_FOR_DISPATCH,
      ]),
    };
    if (destinationCity) where.destinationCity = destinationCity;

    const candidates = await this.parcelRepo.find({
      where,
      // Show the most recently received/registered parcels first in the
      // office dispatch queue; older waiting parcels remain below.
      order: { createdAt: 'DESC' } as any,
    });
    return candidates.map((p) => ({ ...p, customerNumber: customerParcelNumber(p) }));
  }

  // ── Consolidated shipment: many orders inside one physical box/bus package,
  // filled up over the course of a day and handed off to a partner Super
  // Agent as one batch — this is what "Hamisha" means for more than one
  // parcel. The receiving agent gets exactly ONE message covering the whole
  // batch (not one per parcel), sent when the origin agent finalizes with
  // transport info; each BUYER still gets told immediately, individually,
  // as their own parcel is added — those are two different audiences with
  // two different reasons to be told, confirmed directly with the user.
  //
  // The last-mile agent/contact is resolved and locked in HERE, at creation
  // — not at dispatch — because that's when the first buyer SMS needs to
  // already know who to name. dispatchBulkShipment() below only ever adds
  // transport details on top of an already-known destination.
  //
  // Previously broken end-to-end — wrote to entity fields that don't exist
  // (parcelCount vs the real totalParcels, courierName/courierCost vs the
  // real transportCompany/totalShippingCost), never set the NOT-NULL
  // originCity column (every call threw a DB error), and never linked the
  // tracking numbers it was given — the consolidation itself never happened.
  async createBulkShipment(
    user: User,
    dto: {
      destinationCity: string;
      destinationSuperAgentId?: number;
      manualContactName?: string;
      manualContactPhone?: string;
      manualContactCity?: string;
      manualContactAddress?: string;
      trackingNumbers: string[];
      notes?: string;
    },
    roleContext?: RoleContext,
  ) {
    const agent = roleContext?.roleType === AccountRoleType.SUPER_AGENT && roleContext.userId === user.id
      ? await this.superAgentRepo.findOne({ where: { id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE } })
      : null;
    if (!agent || (agent.workspaceId != null && agent.workspaceId !== roleContext?.workspaceId)) {
      throw new ForbiddenException('An active origin hub must create the shipment');
    }
    if (!dto.trackingNumbers?.length) {
      throw new BadRequestException('At least one order/parcel is required');
    }
    if (!String(dto.destinationCity || '').trim()) {
      throw new BadRequestException('Shipment destination city is required');
    }
    const trackingNumbers = [...new Set(dto.trackingNumbers.map(value => String(value || '').trim()).filter(Boolean))];
    if (!trackingNumbers.length) {
      throw new BadRequestException('At least one valid tracking number is required');
    }

    const { lastMileAgent, shipmentFields } = await this.resolveLastMile(dto, isTrainingOffice(agent));
    if (lastMileAgent && lastMileAgent.city.trim().toLowerCase() !== dto.destinationCity.trim().toLowerCase()) {
      throw new BadRequestException('Receiving hub must be in the shipment destination city');
    }

    const shipment = await this.bulkRepo.save(
      this.bulkRepo.create({
        superAgent: agent,
        originCity: agent.city,
        destinationCity: dto.destinationCity,
        notes: dto.notes || null,
        status: BulkShipmentStatus.OPEN,
        ...shipmentFields,
      }),
    );

    let result: Awaited<ReturnType<SuperAgentsService['linkParcelsAndNotifyBuyers']>>;
    try {
      result = await this.linkParcelsAndNotifyBuyers(
        agent,
        shipment,
        trackingNumbers,
        lastMileAgent,
      );
    } catch (error) {
      // Linking runs in its own transaction. If it aborts, remove only the
      // still-empty OPEN batch created above; never touch a batch that another
      // operation has already populated or dispatched.
      await this.bulkRepo.delete({
        id: shipment.id,
        status: BulkShipmentStatus.OPEN,
        totalParcels: 0,
      });
      throw error;
    }
    // Never leave an empty OPEN batch behind when selected parcels became
    // ineligible between the candidate list and the transactional link.
    if (result.linkedCount === 0) {
      await this.bulkRepo.delete({ id: shipment.id, status: BulkShipmentStatus.OPEN, totalParcels: 0 });
      throw new BadRequestException('Hakuna kifurushi kilichoweza kuunganishwa. Pakia upya orodha na uchague mizigo iliyo tayari.');
    }

    return { shipmentId: shipment.id, ...result };
  }

  // Add more parcels to an OPEN shipment later the same day — the actual
  // feature being asked for: collect and pack all day, adding to the same
  // batch as each parcel is ready, without re-picking the destination agent
  // every time (already locked in at creation) and without sending the
  // receiving agent a fresh SMS for every single addition.
  async addParcelsToShipment(
    user: User,
    shipmentId: number,
    dto: { trackingNumbers: string[] },
    roleContext?: RoleContext,
  ) {
    if (!dto.trackingNumbers?.length) {
      throw new BadRequestException('At least one order/parcel is required');
    }
    const shipment = await this.bulkRepo.findOne({
      where: { id: shipmentId },
      relations: { superAgent: true, lastMileSuperAgent: true },
    });
    if (!shipment) throw new NotFoundException('Bulk shipment not found');
    const agent = await this.assertOwnsBulkShipment(user, shipment, roleContext);
    if (!agent) throw new BadRequestException('Super Agent profile not found');
    if (shipment.status !== BulkShipmentStatus.OPEN) {
      throw new BadRequestException(
        'This shipment has already been dispatched — start a new one',
      );
    }

    const result = await this.linkParcelsAndNotifyBuyers(
      agent,
      shipment,
      dto.trackingNumbers,
      (shipment as any).lastMileSuperAgent || null,
    );
    return { shipmentId: shipment.id, ...result };
  }

  // This agent's own OPEN shipments — lets the UI offer "add to the batch
  // already headed to Iringa" instead of always starting a new one.
  /** The transport this office can load a shehena onto (own and partners'). */
  async officeTransport(user: User) {
    const agent = await this.resolveActingSuperAgent(user.id);
    if (!agent) throw new BadRequestException('Super Agent profile not found');
    if (!this.shehenaTransport) return { transport: [], ready: false };
    return { transport: await this.shehenaTransport.listFor(agent.id), ready: await this.shehenaTransport.ready() };
  }

  async shehenaForTransporter(user: User) {
    if (!this.shehenaTransport) return { providers: [], shehena: [] };
    return this.shehenaTransport.forTransporter(user.id);
  }

  async getMyOpenBulkShipments(user: User, roleContext?: RoleContext) {
    const agent = roleContext?.roleType === AccountRoleType.SUPER_AGENT && roleContext.userId === user.id
      ? await this.superAgentRepo.findOne({ where: { id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE } })
      : await this.resolveActingSuperAgent(user.id);
    if (!agent || (roleContext?.roleType === AccountRoleType.SUPER_AGENT && agent.workspaceId != null && agent.workspaceId !== roleContext.workspaceId)) {
      throw new BadRequestException('Active Super Agent profile not found');
    }
    return this.bulkRepo.find({
      where: { superAgent: { id: agent.id }, status: BulkShipmentStatus.OPEN },
      relations: { lastMileSuperAgent: true },
      order: { createdAt: 'DESC' } as any,
    });
  }

  // Shared by createBulkShipment (first parcels) and addParcelsToShipment
  // (every later addition) — same linking + per-buyer-SMS behavior either
  // way, so a parcel added at 5pm gets exactly the same treatment as one
  // added at 9am.
  private async linkParcelsAndNotifyBuyers(
    agent: SuperAgent,
    shipment: BulkShipment,
    trackingNumbers: string[],
    lastMileAgent: SuperAgent | null,
  ) {
    const eligible = [ParcelStatus.RECEIVED_AT_HUB, ParcelStatus.VERIFIED, ParcelStatus.READY_FOR_DISPATCH];
    const parcels = await this.dataSource.transaction(async manager => {
      await manager.query('SELECT id FROM public.bulk_shipment WHERE id=$1 FOR UPDATE', [shipment.id]);
      const current = await manager.getRepository(BulkShipment).findOne({
        where: { id: shipment.id }, relations: { superAgent: true },
      });
      if (!current || current.status !== BulkShipmentStatus.OPEN || current.superAgent?.id !== agent.id) {
        throw new BadRequestException('This shipment is no longer open for parcels');
      }
      const candidates = await manager.getRepository(Parcel).find({
        where: { trackingNumber: In(trackingNumbers), superAgent: { id: agent.id }, bulkShipmentId: IsNull() },
      });
      if (candidates.length) {
        await manager.query('SELECT id FROM public.parcel WHERE id=ANY($1::integer[]) ORDER BY id FOR UPDATE',
          [candidates.map(p => p.id)]);
        await assertFirstMileComplete(manager, candidates.map(p => p.id));
      }
      const valid = candidates.length ? await manager.getRepository(Parcel).find({
        where: { id: In(candidates.map(p => p.id)), superAgent: { id: agent.id },
          bulkShipmentId: IsNull(), status: In(eligible) },
      }) : [];
      const matching = valid.filter(p => p.destinationCity.trim().toLowerCase() === current.destinationCity.trim().toLowerCase());
      if (matching.length) {
        const parcelUpdate: any = { bulkShipmentId: shipment.id };
        if (lastMileAgent) parcelUpdate.destinationSuperAgent = { id: lastMileAgent.id };
        await manager.getRepository(Parcel).update({ id: In(matching.map(p => p.id)) }, parcelUpdate);
        const addedWeight = matching.reduce((sum, p) => sum + Number(p.weightKg || 0), 0);
        await manager.getRepository(BulkShipment).increment({ id: shipment.id }, 'totalParcels', matching.length);
        await manager.getRepository(BulkShipment).increment({ id: shipment.id }, 'totalWeightKg', addedWeight);
      }
      return matching;
    });

    const receiverName =
      lastMileAgent?.businessName ||
      (shipment as any).lastMileContactName ||
      'ofisi';
    const receiverPhone =
      lastMileAgent?.phone || (shipment as any).lastMileContactPhone || '';
    const receiverCity =
      lastMileAgent?.city || (shipment as any).lastMileContactCity || '';
    const receiverAddress =
      lastMileAgent?.address || (shipment as any).lastMileContactAddress || null;

    let buyerSmsSentCount = 0;
    // The customer collects it himself: his one SMS goes out at dispatch, with the transport.
    const selfCollect = customerCollectsSelf(lastMileAgent, (shipment as any).lastMileContactPhone, parcels as any);
    for (const parcel of parcels) {
      if (selfCollect || !(parcel as any).buyerPhone) continue;
      try {
        const sent = await this.smsService.sendSms(
          (parcel as any).buyerPhone,
          withOfficePhone(`${smsSafeName(agent.businessName)}\n\n` +
            `Habari ${(parcel as any).recipientName || ''}! Kifurushi chako (${customerParcelNumber(parcel)}) kitapokelewa na ${smsSafeName(receiverName)}${receiverCity ? ` (${receiverCity})` : ''}.\n\n` +
            `Simu: ${receiverPhone}\n` +
            (receiverAddress ? `Mahali: ${receiverAddress}\n` : '') +
            `\nFuatilia: ${FRONTEND_URL}/?track=${customerTrackRef(parcel)}\n\n` +
            `Verified by Kentexa`, agent),
        );
        if (sent) buyerSmsSentCount++;
      } catch (e: any) {
        console.warn('Shehena buyer SMS failed:', e?.message);
      }
    }

    const notFound = trackingNumbers.filter(
      (tn) => !parcels.some((p) => p.trackingNumber === tn),
    );
    return {
      linkedCount: parcels.length,
      requestedCount: trackingNumbers.length,
      buyerSmsSentCount,
      notFound, // didn't match one of this agent's own unlinked parcels — surfaced so the UI can flag them instead of silently dropping
    };
  }

  // Resolves the registered-vs-manual last-mile target once, shared by
  // create and (implicitly, via the stored fields) every later add.
  private async resolveLastMile(dto: {
    destinationSuperAgentId?: number;
    manualContactName?: string;
    manualContactPhone?: string;
    manualContactCity?: string;
    manualContactAddress?: string;
  }, actingIsTraining = false): Promise<{
    lastMileAgent: SuperAgent | null;
    shipmentFields: Partial<BulkShipment>;
  }> {
    if (dto.destinationSuperAgentId) {
      const lastMileAgent = await this.superAgentRepo.findOne({
        where: { id: dto.destinationSuperAgentId, status: 'active' as any, isTrainingOffice: actingIsTraining },
      });
      if (!lastMileAgent) {
        throw new NotFoundException('Super Agent aliyechaguliwa hapatikani');
      }
      return {
        lastMileAgent,
        shipmentFields: {
          lastMileSuperAgent: { id: lastMileAgent.id } as SuperAgent,
        },
      };
    }
    if (dto.manualContactName && dto.manualContactPhone) {
      return {
        lastMileAgent: null,
        shipmentFields: {
          lastMileContactName: dto.manualContactName,
          lastMileContactPhone: dto.manualContactPhone,
          lastMileContactCity: dto.manualContactCity || null,
          lastMileContactAddress: dto.manualContactAddress || null,
        },
      };
    }
    throw new BadRequestException(
      'Chagua ofisi ya huko au jaza jina na simu ya atakayepokea',
    );
  }

  // Finalize — add transport details and hand the WHOLE batch off in one
  // consolidated message to the receiving agent. No last-mile re-selection
  // here; that was already locked in when the shipment was created.
  async dispatchBulkShipment(
    user: User,
    shipmentId: number,
    dto: {
      transportCompany?: string;
      /** A transporter on KenteXa: the office's own or a partner (shehena-transport.service). */
      transportProviderId?: number;
      transportRef?: string;
      totalShippingCost?: number;
      courierCostReceipt?: string;
      notes?: string;
    },
    roleContext?: RoleContext,
  ) {
    const shipment = await this.bulkRepo.findOne({
      where: { id: shipmentId },
      relations: { superAgent: true, lastMileSuperAgent: true },
    });
    if (!shipment) throw new NotFoundException('Bulk shipment not found');
    const agent = await this.assertOwnsBulkShipment(user, shipment, roleContext);
    if (shipment.status !== BulkShipmentStatus.OPEN) {
      throw new BadRequestException('This shipment has already been dispatched');
    }
    if (!roleContext || roleContext.userId !== user.id ||
        ![AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN].includes(roleContext.roleType) ||
        (roleContext.roleType === AccountRoleType.SUPER_AGENT &&
          (roleContext.profileId !== agent?.id || agent?.status !== SuperAgentStatus.ACTIVE))) {
      throw new ForbiddenException('An active origin hub or admin role must dispatch this shipment');
    }

    // The transporter on KenteXa that carries it (own or partner), checked before anything changes.
    const carrier = dto.transportProviderId != null && this.shehenaTransport && shipment.superAgent?.id
      ? await this.shehenaTransport.assertUsable(shipment.superAgent.id, Number(dto.transportProviderId))
      : null;
    // A selected Kentexa transporter must be durably linked in the same
    // transaction as dispatch. Do not dispatch first and silently lose the
    // assignment if a later best-effort UPDATE fails.
    if (carrier && !(await this.shehenaTransport!.ready())) {
      throw new ConflictException('Usafiri wa Kentexa haujawezeshwa kikamilifu. Hakuna kilichotumwa; jaribu tena baadaye.');
    }
    if (carrier && !String(dto.transportCompany || '').trim()) dto = { ...dto, transportCompany: carrier.name };

    const lastMileAgent = (shipment as any).lastMileSuperAgent as SuperAgent | null;
    const receiverName =
      lastMileAgent?.businessName || (shipment as any).lastMileContactName;
    const receiverPhone =
      lastMileAgent?.phone || (shipment as any).lastMileContactPhone;

    const parcels = await this.dataSource.transaction(async manager => {
      await manager.query('SELECT id FROM public.bulk_shipment WHERE id=$1 FOR UPDATE', [shipmentId]);
      const current = await manager.getRepository(BulkShipment).findOne({
        where: { id: shipmentId }, relations: { superAgent: true },
      });
      if (!current || current.status !== BulkShipmentStatus.OPEN ||
          current.superAgent?.id !== shipment.superAgent?.id) {
        throw new BadRequestException('This shipment is no longer open for dispatch');
      }
      const candidates = await manager.getRepository(Parcel).find({
        where: { bulkShipmentId: shipmentId }, relations: { superAgent: true }, order: { id: 'ASC' },
      });
      if (!candidates.length) throw new BadRequestException('Add a parcel before dispatching');
      await manager.query('SELECT id FROM public.parcel WHERE id=ANY($1::integer[]) ORDER BY id FOR UPDATE',
        [candidates.map(p => p.id)]);
      const locked = await manager.getRepository(Parcel).find({
        where: { bulkShipmentId: shipmentId }, relations: { superAgent: true }, order: { id: 'ASC' },
      });
      await assertFirstMileComplete(manager, locked.map(p => p.id));
      const eligible = [ParcelStatus.RECEIVED_AT_HUB, ParcelStatus.VERIFIED, ParcelStatus.READY_FOR_DISPATCH];
      if (locked.length !== candidates.length || locked.some(p =>
        !eligible.includes(p.status) || p.superAgent?.id !== current.superAgent?.id ||
        p.destinationCity.trim().toLowerCase() !== current.destinationCity.trim().toLowerCase())) {
        throw new BadRequestException('Shipment contains a parcel that is no longer ready for dispatch');
      }
      const dispatchedAt = new Date();
      await manager.getRepository(BulkShipment).update(shipmentId, {
        status: BulkShipmentStatus.DISPATCHED,
        dispatchTime: dispatchedAt,
        transportCompany: dto.transportCompany || null,
        transportRef: dto.transportRef || null,
        totalShippingCost: dto.totalShippingCost || 0,
        courierCostReceipt: dto.courierCostReceipt || null,
        notes: dto.notes || shipment.notes,
      });
      if (carrier) {
        await manager.query(
          'UPDATE public.bulk_shipment SET "transportProviderId" = $2 WHERE id = $1',
          [shipmentId, carrier.id],
        );
      }
      for (const parcel of locked) {
        await manager.getRepository(Parcel).update(parcel.id, {
          status: ParcelStatus.DISPATCHED, dispatchTime: dispatchedAt,
        });
        await manager.getRepository(ParcelTracking).insert({
          parcel, status: ParcelStatus.DISPATCHED, city: shipment.originCity,
          note: `Imetumwa pamoja na vifurushi vingine kwenda kwa ${receiverName}${dto.transportCompany ? ` via ${dto.transportCompany}` : ''}`,
          updatedBy: agent?.businessName || user.name || '',
          handlerPhone: agent?.phone || user.phone || null,
          handlerLocation: shipment.originCity || null, handlerType: 'super_agent',
        });
      }
      return locked;
    });

    for (const parcel of parcels) {
      await this.addTrackingEvent(
        parcel,
        ParcelStatus.DISPATCHED,
        shipment.originCity,
        `Imetumwa pamoja na vifurushi vingine kwenda kwa ${receiverName}${dto.transportCompany ? ` via ${dto.transportCompany}` : ''}`,
        agent?.businessName || user.name || '',
        {
          phone: agent?.phone || user.phone || undefined,
          location: shipment.originCity || undefined,
          type: 'super_agent',
        },
        true,
      );
    }

    // One hand-over code for the whole shehena (owner approved 2026-11-02): the staff write
    // it on the package, the receiving office gets it in its SMS, a KenteXa transporter types it.
    const handoverCode = this.shehenaCodes ? await this.shehenaCodes.issue(shipmentId).catch(() => null) : null;

    if (carrier && this.shehenaTransport) {
      // The transporter sees the transactionally linked shehena on its dashboard
      // (in-app only: no KenteXa SMS spent).
      const [owner] = await this.dataSource.query(`SELECT "userId" FROM public.transport_provider WHERE id = $1`, [carrier.id]).catch(() => []);
      if (owner?.userId) {
        this.inAppNotif.notify({
          userId: Number(owner.userId), type: 'shipment_created' as any, title: 'Shehena mpya',
          body: `${agent?.businessName || 'Ofisi'} imekupa vifurushi ${parcels.length} kwenda ${shipment.destinationCity}.` +
            (handoverCode ? ' Ukipokea, andika namba ya shehena iliyo kwenye mzigo.' : ''),
          icon: '📦', actionPage: 'TransportProviderDashboard',
        }).catch(() => {});
      }
    }

    // ONE message to the receiving agent covering the whole batch — the
    // actual gap being closed. A long tracking-number list gets truncated
    // so the SMS stays a normal length; the dashboard has the full list.
    let agentNotifySent = false;
    const trackingList = parcels.map((p) => customerParcelNumber(p)).filter(Boolean);
    const listLine =
      trackingList.length <= 8
        ? trackingList.join(', ')
        : `${trackingList.slice(0, 8).join(', ')} na vingine ${trackingList.length - 8}`;
    if (customerCollectsSelf(lastMileAgent, receiverPhone, parcels as any)) {
      // One SMS to the customer: where it goes, by which transport, the ticket, and that he collects it.
      for (const parcel of parcels) {
        try {
          const sent = await this.smsService.sendSms(
            receiverPhone,
            withOfficePhone(`${smsSafeName(agent?.businessName)}\n\n` +
              `Habari ${smsSafeName((parcel as any).recipientName || receiverName)}! Mzigo wako (${customerParcelNumber(parcel)}) umetumwa kwenda ${shipment.destinationCity}.\n` +
              (dto.transportCompany ? `Usafiri: ${dto.transportCompany}\n` : '') +
              (dto.transportRef ? `Tiketi/Rejea: ${dto.transportRef}\n` : '') +
              `Utauchukua mwenyewe ukifika.\n\n` +
              `Fuatilia: ${FRONTEND_URL}/?track=${customerTrackRef(parcel)}\n\n` +
              `Verified by Kentexa`, agent),
          );
          agentNotifySent = agentNotifySent || !!sent;
        } catch (e: any) {
          console.warn('Shehena self-collect SMS failed:', e?.message);
        }
      }
    } else if (receiverPhone) {
      try {
        agentNotifySent = await this.smsService.sendSms(
          receiverPhone,
          `KenteXa\n\n` +
            `Habari ${smsSafeName(receiverName)}, ${smsSafeName(agent?.businessName)} amekukabidhi vifurushi ${parcels.length} vinavyokuja kwako.\n\n` +
            `Vifurushi: ${listLine}\n` +
            `Mtumaji: ${smsSafeName(agent?.businessName)} (${agent?.phone || user.phone || ''})\n` +
            (dto.transportCompany ? `Usafiri: ${dto.transportCompany}\n` : '') +
            (dto.transportRef ? `Tiketi/Rejea: ${dto.transportRef}\n` : '') +
            (handoverCode && lastMileAgent ? `Namba ya shehena: ${handoverCode} (andika ukipokea)\n` : '') +
            `\nVerified by Kentexa`,
        );
      } catch (e: any) {
        console.warn('Shehena dispatch agent-notify SMS failed:', e?.message);
      }
    }
    if (lastMileAgent?.user?.id) {
      this.inAppNotif
        .notify({
          userId: lastMileAgent.user.id,
          type: 'shipment_created' as any,
          title: '📦 Shehena Inakuja',
          body: `${agent?.businessName} amekukabidhi vifurushi ${parcels.length}${dto.transportCompany ? ` via ${dto.transportCompany}` : ''}.`,
          icon: '📦',
          actionPage: 'SuperAgentDashboard',
        })
        .catch(() => {});
    }

    return {
      message: 'Bulk shipment dispatched',
      shipmentId,
      parcelsDispatched: parcels.length,
      agentNotifySent,
      transportProviderId: carrier?.id ?? null,
      handoverCode,
    };
  }

  // ── Shehena hand-over code (owner approved 2026-11-02) ─────────────────────

  /** The calling office: an active Super Agent in the caller's own role. */
  private async activeOfficeFor(user: User, roleContext?: RoleContext): Promise<SuperAgent> {
    if (!roleContext || roleContext.roleType !== AccountRoleType.SUPER_AGENT || roleContext.userId !== user.id) {
      throw new ForbiddenException('An active office role is required');
    }
    const office = await this.superAgentRepo.findOne({ where: { id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE } });
    if (!office || (office.workspaceId != null && office.workspaceId !== roleContext.workspaceId)) {
      throw new ForbiddenException('An active office role is required');
    }
    return office;
  }

  /** Recover a handover code after dispatch if code issuance previously failed. */
  async recoverShehenaCode(user: User, bulkId: number, roleContext?: RoleContext) {
    if (!this.shehenaCodes) throw new ConflictException('Huduma ya namba za shehena haijawezeshwa bado.');
    const office = await this.activeOfficeFor(user, roleContext);
    const shipment = await this.bulkRepo.findOne({
      where: { id: bulkId },
      relations: { superAgent: true, lastMileSuperAgent: true },
    });
    if (!shipment) throw new NotFoundException('Shehena haipatikani.');
    if (shipment.superAgent?.id !== office.id) throw new ForbiddenException('Shehena hii si ya ofisi yako.');
    if (shipment.status !== BulkShipmentStatus.DISPATCHED) {
      throw new ConflictException('Namba inaweza kurejeshwa kwa shehena iliyokwisha tumwa tu.');
    }
    const handoverCode = await this.shehenaCodes.issue(bulkId);
    if (!handoverCode) throw new ConflictException('Namba ya shehena haijawezeshwa kwenye mfumo bado.');
    const receiverPhone = shipment.lastMileSuperAgent?.phone || shipment.lastMileContactPhone;
    let receiverNotified = false;
    if (receiverPhone) {
      try {
        receiverNotified = !!(await this.smsService.sendSms(
          receiverPhone,
          `KenteXa: Namba ya kupokea shehena ${shipment.shipmentCode || bulkId} kutoka ${office.businessName} ni ${handoverCode}. Itumie kuthibitisha kupokea mzigo. Verified by Kentexa.`,
        ));
      } catch (error: any) {
        console.warn('Shehena recovery SMS failed:', error?.message);
      }
    }
    return { id: bulkId, handoverCode, receiverNotified };
  }

  /** Sending office: its dispatched shehena with their codes (to write on the package). */
  async shehenaSent(user: User, roleContext?: RoleContext) {
    const office = await this.activeOfficeFor(user, roleContext);
    return this.shehenaCodes ? this.shehenaCodes.sentBy(office.id) : [];
  }

  /** Receiving office: shehena on the way to it. */
  async shehenaIncoming(user: User, roleContext?: RoleContext) {
    const office = await this.activeOfficeFor(user, roleContext);
    return this.shehenaCodes ? this.shehenaCodes.incomingFor(office.id) : [];
  }

  /**
   * Receiving office: the shehena code (or a reason) receives every parcel in it in one step,
   * each by the normal arrival rule (custody receipt, the receiver's SMS).
   */
  async receiveShehena(user: User, bulkId: number, dto: { code?: string; reason?: string }, roleContext?: RoleContext) {
    if (!this.shehenaCodes) throw new NotFoundException('Shehena haipatikani.');
    const office = await this.activeOfficeFor(user, roleContext);
    const check = await this.shehenaCodes.checkReceive(office.id, bulkId, dto || {});
    const note = check.withCode
      ? `Imefika ${office.city} kwenye shehena (namba imethibitishwa).`
      : `Imefika ${office.city} kwenye shehena bila namba: ${check.reason}`;
    let received = 0;
    const skipped: string[] = Array.isArray((check as any).skippedTrackingNumbers)
      ? (check as any).skippedTrackingNumbers.map((value: unknown) => String(value))
      : [];
    for (const trackingNumber of check.trackingNumbers) {
      try {
        await this.confirmShipmentArrived(user, trackingNumber, { note }, roleContext);
        received++;
      } catch {
        skipped.push(trackingNumber);
      }
    }
    // A batch is only complete when every parcel has reached the receiving hub.
    // Keep partially received batches in the incoming queue so skipped parcels can
    // be retried; marking the whole batch arrived here would hide those parcels.
    const complete = skipped.length === 0;
    if (complete) await this.shehenaCodes.markArrived(bulkId, check.reason);
    return { id: bulkId, received, skipped, complete, withCode: check.withCode };
  }

  /** Transporter on KenteXa: types the code to confirm it took the shehena. */
  async transporterConfirmShehena(user: User, bulkId: number, code: string) {
    if (!this.shehenaCodes) throw new NotFoundException('Shehena haipatikani.');
    const result = await this.shehenaCodes.transporterConfirm(user.id, bulkId, code);
    if (!result.replay) {
      const parcels = await this.parcelRepo.find({ where: { bulkShipmentId: bulkId } as any }).catch(() => [] as Parcel[]);
      for (const parcel of parcels) {
        await this.trackingRepo.save(this.trackingRepo.create({
          parcel, status: parcel.status, city: parcel.originCity || '',
          note: `Usafiri ${result.carrierName} umepokea shehena (namba imethibitishwa).`,
          updatedBy: result.carrierName, handlerPhone: null, handlerLocation: parcel.originCity || null, handlerType: 'system',
        } as any)).catch(() => undefined);
      }
    }
    return { id: result.id, confirmedAt: result.confirmedAt };
  }

  // Ownership check for bulk shipments, mirroring assertOwnsParcel — a
  // Super Agent may only act on their own hub's consolidated shipments;
  // ADMIN may act on any.
  private async assertOwnsBulkShipment(
    user: User,
    shipment: BulkShipment,
    roleContext?: RoleContext,
  ) {
    if (!roleContext || roleContext.userId !== user.id ||
        ![AccountRoleType.SUPER_AGENT, AccountRoleType.ADMIN].includes(roleContext.roleType)) {
      throw new ForbiddenException('An active hub or admin role is required');
    }
    if (!shipment.superAgent) throw new BadRequestException('Shipment has no verified origin hub');
    if (roleContext?.roleType === AccountRoleType.ADMIN) {
      return shipment.superAgent || null;
    }
    const agent = roleContext?.roleType === AccountRoleType.SUPER_AGENT &&
      roleContext.userId === user.id && roleContext.profileId
      ? await this.superAgentRepo.findOne({ where: { id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE } })
      : null;
    if (!agent || (agent.workspaceId != null && agent.workspaceId !== roleContext?.workspaceId) ||
        shipment.superAgent?.id !== agent.id) {
      throw new ForbiddenException('Not your consolidated shipment');
    }
    return agent;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // COURIER COST LEDGER
  // ══════════════════════════════════════════════════════════════════════════

  async getCourierCostLedger() {
    // Was parcelRepo-only — bulk-shipment courier costs (totalShippingCost)
    // never appeared here at all, even though dispatchBulkShipment stores
    // them, so admin had no visibility into unsettled bulk courier costs.
    const [parcels, bulkShipments] = await Promise.all([
      this.parcelRepo.find({
        where: { agentPaidOut: false },
        relations: { superAgent: true },
        order: { dispatchTime: 'DESC' } as any,
      }),
      this.bulkRepo.find({
        where: { agentPaidOut: false } as any,
        relations: { superAgent: true },
        order: { dispatchTime: 'DESC' } as any,
      }),
    ]);

    const parcelRows = parcels
      .filter((p) => Number((p as any).courierCost || 0) > 0)
      .map((p) => ({
        type: 'parcel' as const,
        id: p.trackingNumber,
        trackingNumber: p.trackingNumber,
        agentName: p.superAgent?.businessName,
        agentCity: p.superAgent?.city,
        courierCost: Number((p as any).courierCost),
        courierName: (p as any).courierName,
        transportRef: (p as any).transportRef,
        dispatchTime: (p as any).dispatchTime,
        costFlagged: (p as any).costFlagged,
        costNote: (p as any).costNote,
      }));

    const bulkRows = bulkShipments
      .filter((b) => Number(b.totalShippingCost || 0) > 0)
      .map((b) => ({
        type: 'bulk' as const,
        id: String(b.id),
        trackingNumber: b.shipmentCode,
        agentName: b.superAgent?.businessName,
        agentCity: b.superAgent?.city,
        courierCost: Number(b.totalShippingCost),
        courierName: b.transportCompany,
        transportRef: b.transportRef,
        dispatchTime: b.dispatchTime,
        costFlagged: b.costFlagged,
        costNote: b.costNote,
      }));

    return [...parcelRows, ...bulkRows].sort((a, b) => {
      const at = a.dispatchTime ? new Date(a.dispatchTime).getTime() : 0;
      const bt = b.dispatchTime ? new Date(b.dispatchTime).getTime() : 0;
      return bt - at;
    });
  }

  async markCostSettled(type: 'parcel' | 'bulk', id: string) {
    if (type === 'parcel') {
      await this.parcelRepo.update(
        { trackingNumber: id },
        {
          agentPaidOut: true,
        },
      );
    } else {
      // BulkShipment's real column is agentPaidOut — courierCostSettled
      // isn't a column on this entity at all, so this silently did
      // nothing (typed through `as any`) for every bulk-settle attempt.
      await this.bulkRepo.update(Number(id), {
        agentPaidOut: true,
      });
    }
    return { message: 'Marked as settled' };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // HELPERS
  // ══════════════════════════════════════════════════════════════════════════

  private generateTrackingNumber(city: string): string {
    const cityCode = (city || 'KTX')
      .slice(0, 3)
      .toUpperCase()
      .replace(/\s/g, '');
    const ts = Date.now().toString(36).toUpperCase();
    return `KTX-${cityCode}-${ts}`;
  }

  private generateAgentCode(city: string, id: number): string {
    const code = (city || 'KTX').slice(0, 3).toUpperCase().replace(/\s/g, '');
    return `SA-${code}-${String(id).padStart(3, '0')}`;
  }

  // ══════════════════════════════════════════════════════════════════════════
  // UPDATE PARCEL STATUS — used by Super Agent dashboard status modal
  // Handles every status transition in the intercity flow including
  // transit hubs (e.g. Songea receiving and re-dispatching to Mbinga)
  // ══════════════════════════════════════════════════════════════════════════

  // A receiving hub's own confirmation is the first verified possession
  // after transit. A provider's arrival report is never enough for this.
  // A provider's verified collection identifies the previous custodian only
  // when its assignment still binds this exact parcel and destination.
  // Older parcels with no verified carrier collection retain unknown origin.
  private async recordDestinationHubReceipt(
    parcel: Parcel, hub: SuperAgent, user: User, roleContext: RoleContext,
    target: ParcelStatus.ARRIVED_AT_HUB | ParcelStatus.AWAITING_BUYER,
    note: string,
  ): Promise<void> {
    await this.dataSource.transaction(async manager => {
      if (target === ParcelStatus.AWAITING_BUYER && parcel.order?.id) {
        await manager.query('SELECT id FROM public."order" WHERE id=$1 FOR UPDATE', [parcel.order.id]);
      }
      await manager.query('SELECT id FROM public.parcel WHERE id=$1 FOR UPDATE', [parcel.id]);
      const current = await manager.getRepository(Parcel).findOne({
        where: { id: parcel.id },
        relations: { superAgent: true, destinationSuperAgent: true, order: true },
      });
      if (!current || ![ParcelStatus.DISPATCHED, ParcelStatus.IN_TRANSIT, ParcelStatus.ARRIVED_AT_HUB].includes(current.status)) {
        throw new ConflictException('Parcel is not awaiting destination hub receipt');
      }
      if (current.destinationSuperAgent?.id != null
        ? current.destinationSuperAgent.id !== hub.id
        : current.destinationCity.trim().toLowerCase() !== hub.city.trim().toLowerCase()) {
        throw new ForbiddenException('Only the assigned destination hub can receive this parcel');
      }
      const receipt = await manager.getRepository(ParcelCustodyEvent).findOne({
        where: { parcelId: parcel.id, eventKind: 'destination_hub_received' },
      });
      if (receipt && (current.status !== ParcelStatus.ARRIVED_AT_HUB ||
          target !== ParcelStatus.AWAITING_BUYER || receipt.toCustodianId !== hub.id)) {
        throw new ConflictException('Destination hub already received this parcel');
      }
      if (!receipt) {
        const previous = await manager.getRepository(ParcelCustodyEvent).findOne({
          where: { parcelId: parcel.id }, order: { recordedAt: 'DESC', id: 'DESC' },
        });
        let carrierAssignment: TransportAssignment | null = null;
        let shehenaCarrierId: number | null = null;
        if (previous?.eventKind === 'transport_provider_collected') {
          if (previous.toCustodianType !== 'transport_provider' || previous.toCustodianId == null) {
            throw new ConflictException('Carrier custody evidence is incomplete');
          }
          if (previous.evidenceRef?.startsWith('shehena:')) {
            const batchId = Number(previous.evidenceRef.slice('shehena:'.length));
            if (!Number.isSafeInteger(batchId) || batchId <= 0 || current.bulkShipmentId !== batchId) {
              throw new ConflictException('Shehena carrier evidence does not match this parcel');
            }
            const [batch] = await manager.query(
              `SELECT id, "transportProviderId", "transportConfirmedAt", "lastMileSuperAgentId", "destinationCity"
                 FROM public.bulk_shipment WHERE id = $1 FOR UPDATE`, [batchId]);
            if (!batch || Number(batch.transportProviderId) !== previous.toCustodianId ||
                !batch.transportConfirmedAt || Number(batch.lastMileSuperAgentId) !== hub.id ||
                String(batch.destinationCity || '').trim().toLowerCase() !== hub.city.trim().toLowerCase() ||
                previous.actorProviderId !== previous.toCustodianId) {
              throw new ConflictException('Shehena carrier confirmation does not match destination receipt');
            }
            shehenaCarrierId = previous.toCustodianId;
          } else {
            if (previous.assignmentId == null) {
              throw new ConflictException('Carrier custody evidence is incomplete');
            }
            await manager.query('SELECT id FROM public.transport_assignment WHERE id=$1 FOR UPDATE', [previous.assignmentId]);
            carrierAssignment = await manager.getRepository(TransportAssignment).findOne({
              where: { id: previous.assignmentId },
            });
            if (!carrierAssignment || carrierAssignment.parcelRefId !== current.id ||
                carrierAssignment.providerId !== previous.toCustodianId ||
                ![AssignmentStatus.COLLECTED, AssignmentStatus.DEPARTED,
                  AssignmentStatus.ARRIVED, AssignmentStatus.COMPLETED].includes(carrierAssignment.status) ||
                carrierAssignment.toCity?.trim().toLowerCase() !== hub.city.trim().toLowerCase()) {
              throw new ConflictException('Carrier assignment does not match destination receipt');
            }
          }
        }
        await manager.getRepository(ParcelCustodyEvent).insert({
          parcelId: parcel.id, eventKind: 'destination_hub_received',
          operationKey: `destination-hub-received:${hub.id}`,
          fromCustodianType: carrierAssignment || shehenaCarrierId ? 'transport_provider' : null,
          fromCustodianId: carrierAssignment?.providerId ?? shehenaCarrierId,
          toCustodianType: 'super_agent', toCustodianId: hub.id,
          actorSource: 'account_role', actorUserId: user.id,
          actorAccountRoleId: roleContext.accountRoleId, actorRoleType: roleContext.roleType,
          actorWorkspaceId: roleContext.workspaceId ?? null,
          actorProviderId: null, hubId: hub.id,
          assignmentId: carrierAssignment?.id ?? null, evidenceRef: shehenaCarrierId ? `shehena:${current.bulkShipmentId}` : null,
        });
        await manager.getRepository(ParcelTracking).insert({
          parcel: current, status: ParcelStatus.ARRIVED_AT_HUB, city: hub.city,
          note: target === ParcelStatus.ARRIVED_AT_HUB ? note : `Imepokelewa kwenye hub ya ${hub.city}`,
          updatedBy: hub.businessName, handlerPhone: hub.phone || user.phone || null,
          handlerLocation: hub.address || hub.city, handlerType: 'super_agent',
        });
      }
      await manager.getRepository(Parcel).update(parcel.id, {
        status: target, arrivedAtHubTime: current.arrivedAtHubTime || new Date(),
        ...(current.destinationSuperAgent ? {} : { destinationSuperAgent: { id: hub.id } as SuperAgent }),
      });
      if (target === ParcelStatus.AWAITING_BUYER) {
        if (current.order?.id) {
          await manager.getRepository(Order).update(current.order.id, { status: OrderStatus.READY_PICKUP });
        }
        await manager.getRepository(ParcelTracking).insert({
          parcel: current, status: ParcelStatus.AWAITING_BUYER, city: hub.city,
          note, updatedBy: hub.businessName,
          handlerPhone: hub.phone || user.phone || null,
          handlerLocation: hub.address || hub.city, handlerType: 'super_agent',
        });
      }
    });
  }

  async updateParcelStatus(
    user: User,
    trackingNumber: string,
    dto: {
      status: ParcelStatus;
      city: string;
      note?: string;
      // Cash on Delivery — the amount the handling agent physically
      // collected from the buyer right now. Required (and validated
      // against the order's own codRemainingBalance) only when marking a
      // COD order DELIVERED; ignored for every other status/order.
      codBalanceCollected?: number;
    },
    roleContext?: RoleContext,
  ) {
    if (dto.status === ParcelStatus.SELF_PICKUP) {
      throw new BadRequestException('Use the receiving-hub pickup handover action');
    }
    // The status sheet has no physical recipient proof. In particular, its
    // legacy COD branch would release seller proceeds before verified custody.
    // The dedicated pickup / Agent handover flows own these transitions.
    if ([ParcelStatus.OUT_FOR_DELIVERY, ParcelStatus.DELIVERED].includes(dto.status)) {
      throw new BadRequestException(
        'Use verified recipient pickup or Agent handover and delivery actions',
      );
    }
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: {
        order: { buyer: true, seller: true },
        seller: true,
        superAgent: true,
        destinationSuperAgent: true,
      },
    });
    if (!parcel)
      throw new NotFoundException(`Kifurushi ${trackingNumber} hakipatikani`);
    // The pickup task owns every first-mile status change; a free-form status
    // edit must not fake hub receipt (or anything after it) for such a Parcel.
    await assertFirstMileComplete(this.dataSource, parcel.id);

    if (parcel.status === ParcelStatus.SELF_PICKUP) {
      throw new ConflictException('Recipient handover is already complete');
    }
    if (parcel.localAgentId != null &&
        [ParcelStatus.OUT_FOR_DELIVERY, ParcelStatus.DELIVERED].includes(dto.status)) {
      throw new ConflictException('Assigned Agent must confirm the separate physical handover');
    }

    if ([ParcelStatus.ARRIVED_AT_HUB, ParcelStatus.AWAITING_BUYER].includes(parcel.status) &&
        parcel.buyerRequestedDelivery !== true &&
        [ParcelStatus.OUT_FOR_DELIVERY, ParcelStatus.DELIVERED].includes(dto.status)) {
      throw new ConflictException('Recipient choice or verified hub pickup is required');
    }

    // Dedicated dispatch owns the row lock, assignment validation and
    // tracking transaction. A free-form status edit must not bypass it.
    if (dto.status === ParcelStatus.DISPATCHED) {
      throw new BadRequestException('Use the dispatch action to send this parcel');
    }
    if (dto.status === ParcelStatus.IN_TRANSIT && PRE_DISPATCH_STATUSES.has(parcel.status)) {
      throw new BadRequestException('Parcel must be dispatched before it can be marked in transit');
    }
    if (DESTINATION_ONLY_STATUSES.has(dto.status) && dto.status !== ParcelStatus.ARRIVED_AT_HUB) {
      if (PRE_DISPATCH_STATUSES.has(parcel.status) ||
          [ParcelStatus.DISPATCHED, ParcelStatus.IN_TRANSIT].includes(parcel.status)) {
        throw new BadRequestException('Receiving hub must confirm the parcel before destination delivery');
      }
      if (parcel.status === ParcelStatus.ARRIVED_AT_HUB) {
        const receipt = await this.dataSource.getRepository(ParcelCustodyEvent).findOne({
          where: { parcelId: parcel.id, eventKind: 'destination_hub_received' },
        });
        if (!receipt) throw new BadRequestException('Receiving hub must confirm physical receipt first');
      }
    }

    // Ownership + direction check — the origin hub owns everything up
    // through dispatch; only the destination hub may declare a parcel
    // arrived/awaiting/delivered. Without this, either side could fire the
    // other's customer-facing SMS by picking the wrong option from their
    // own parcel's status dropdown. Falls back to allowing the origin hub
    // for destination-side statuses ONLY if no destination hub was ever
    // assigned (single-agent-covers-both-ends case) — otherwise a real
    // assigned destination hub is the sole owner of those statuses.
    const handlerAgent = dto.status === ParcelStatus.ARRIVED_AT_HUB &&
      roleContext?.roleType === AccountRoleType.SUPER_AGENT && roleContext.userId === user.id
      ? await this.superAgentRepo.findOne({ where: {
          id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE,
        } })
      : await this.resolveActingSuperAgent(user.id).catch(() => null);
    if (dto.status === ParcelStatus.ARRIVED_AT_HUB &&
        (!roleContext || roleContext.roleType !== AccountRoleType.SUPER_AGENT ||
          roleContext.userId !== user.id || !handlerAgent || roleContext.profileId !== handlerAgent.id ||
          (handlerAgent.workspaceId != null && handlerAgent.workspaceId !== roleContext.workspaceId))) {
      throw new ForbiddenException('An active receiving hub must confirm parcel arrival');
    }
    const isAdmin = roleContext?.roleType === AccountRoleType.ADMIN;
    if (!isAdmin) {
      const isOriginAgent = parcel.superAgent?.id === handlerAgent?.id;
      const isDestinationAgent =
        parcel.destinationSuperAgent?.id === handlerAgent?.id;
      if (ORIGIN_ONLY_STATUSES.has(dto.status) && !isOriginAgent) {
        throw new ForbiddenException(
          'Hali hii inaweza kubadilishwa na hub ya asili pekee.',
        );
      }
      if (DESTINATION_ONLY_STATUSES.has(dto.status)) {
        const destinationAssigned = !!parcel.destinationSuperAgent;
        const allowed = destinationAssigned
          ? isDestinationAgent
          : dto.status === ParcelStatus.ARRIVED_AT_HUB
            ? handlerAgent?.city.trim().toLowerCase() === parcel.destinationCity.trim().toLowerCase()
            : isOriginAgent;
        if (!allowed) {
          throw new ForbiddenException(
            'Hali hii inaweza kubadilishwa na hub ya kupokea pekee.',
          );
        }
      }
    }

    // Stage-based gating — WHAT stage the parcel is actually at, not just
    // WHO is clicking. Catches the case the role check above can't: a
    // single-hub same-city parcel (myRole: 'both') where the same agent
    // is both origin and destination, so the role check never fires.
    if (!isAdmin) {
      if (
        DESTINATION_ONLY_STATUSES.has(dto.status) &&
        PRE_DISPATCH_STATUSES.has(parcel.status)
      ) {
        throw new BadRequestException(
          'Kifurushi bado hakijatumwa (dispatched) — hakiwezi kuwekwa kama kimefika mpaka kitumwe kwanza.',
        );
      }
      if (
        ORIGIN_INTAKE_STATUSES.has(dto.status) &&
        !PRE_DISPATCH_STATUSES.has(parcel.status)
      ) {
        throw new BadRequestException(
          'Kifurushi tayari kimeendelea zaidi ya hatua hii — haiwezi kurudishwa nyuma.',
        );
      }
      if (
        ORIGIN_ONLY_STATUSES.has(dto.status) &&
        DESTINATION_REACHED_STATUSES.has(parcel.status)
      ) {
        throw new BadRequestException(
          'Kifurushi tayari kimefika upande wa mpokeaji — hatua za awali hazitumiki tena.',
        );
      }
    }

    // First physical handoff: a registered origin hub receives an existing
    // parcel. Lock the parcel so two intake requests cannot each claim it.
    // Admin overrides are deliberately excluded: they cannot supply a hub
    // custodian or a validated super-agent account role for this evidence.
    if (dto.status === ParcelStatus.RECEIVED_AT_HUB) {
      if (
        !roleContext || roleContext.roleType !== AccountRoleType.SUPER_AGENT ||
        roleContext.userId !== user.id || !handlerAgent ||
        roleContext.profileId !== handlerAgent.id ||
        parcel.superAgent?.id !== handlerAgent.id
      ) {
        throw new ForbiddenException('A verified origin hub must receive this parcel.');
      }
      // A marketplace order has its own receive step (fees, order status): the
      // office list sends it there, and a typed number is refused here.
      if ((parcel.order as any)?.source === 'online') {
        throw new BadRequestException('Hii ni oda ya mtandaoni. Ipokee kwa kitufe "Pokea oda" kwenye Mizigo inayokuja.');
      }
      const note = dto.note || this.statusLabel(dto.status, dto.city);
      await this.dataSource.transaction(async (manager) => {
        const current = await manager.getRepository(Parcel).findOne({
          where: { id: parcel.id },
          lock: { mode: 'pessimistic_write' },
        });
        // Other pre-intake states can represent a local agent holding the
        // parcel; their custody chain needs a separately proven handoff.
        if (!current || current.status !== ParcelStatus.PENDING) {
          throw new ConflictException('Parcel has already been received or moved beyond intake.');
        }
        await manager.getRepository(Parcel).update(parcel.id, { status: ParcelStatus.RECEIVED_AT_HUB });
        await manager.getRepository(ParcelCustodyEvent).insert({
          parcelId: parcel.id,
          eventKind: 'origin_hub_received',
          operationKey: `origin-hub-received:${handlerAgent.id}`,
          fromCustodianType: null,
          fromCustodianId: null,
          toCustodianType: 'super_agent',
          toCustodianId: handlerAgent.id,
          actorSource: 'account_role',
          actorUserId: user.id,
          actorAccountRoleId: roleContext.accountRoleId,
          actorRoleType: roleContext.roleType,
          actorWorkspaceId: roleContext.workspaceId ?? null,
          actorProviderId: null,
          hubId: handlerAgent.id,
          assignmentId: null,
          evidenceRef: null,
        });
        await manager.getRepository(ParcelTracking).save(manager.getRepository(ParcelTracking).create({
          parcel,
          status: ParcelStatus.RECEIVED_AT_HUB,
          city: dto.city,
          note,
          updatedBy: handlerAgent.businessName,
          handlerPhone: handlerAgent.phone || user.phone || null,
          handlerLocation: handlerAgent.address || dto.city,
          handlerType: 'super_agent',
        }));
      });
      // Existing notifications and activity are sent below, after commit.
    }

    if (dto.status === ParcelStatus.ARRIVED_AT_HUB) {
      dto.city = handlerAgent!.city;
      await this.recordDestinationHubReceipt(
        parcel, handlerAgent!, user, roleContext!, ParcelStatus.ARRIVED_AT_HUB,
        dto.note || `Imepokelewa ofisini ${handlerAgent!.city}`,
      );
      // The transaction may have bound an unassigned destination; use the
      // verified receiver's own contact details in the post-commit SMS.
      parcel.destinationSuperAgent = handlerAgent!;
    }

    // Build update payload
    const updates: any = { status: dto.status };
    if (dto.status === ParcelStatus.ARRIVED_AT_HUB) {
      updates.arrivedAtHubTime = new Date();
    }
    if (dto.status === ParcelStatus.DELIVERED) {
      updates.deliveredTime = new Date();
      updates.buyerConfirmed = true;
    }

    // ── Cash on Delivery: collect the remaining balance at the moment of
    // delivery ──────────────────────────────────────────────────────────────
    // Mirrors the shippingFeeCollected* pattern already used elsewhere in
    // this codebase for cash the seller hands the agent — here it's the
    // PRODUCT-PRICE balance the buyer hands the agent instead. Kentexa
    // never touches this cash electronically; it only records that the
    // handling agent collected it, then credits the seller's Wallet for
    // their net share, same as a normal escrow release would.
    const order = parcel.order;
    if (
      dto.status === ParcelStatus.DELIVERED &&
      order?.paymentMethod === OrderPaymentMethod.COD &&
      !order.codBalanceCollected
    ) {
      const expected = Number(order.codRemainingBalance || 0);
      const collected = Number(dto.codBalanceCollected ?? 0);
      if (Math.abs(collected - expected) > 1) {
        throw new BadRequestException(
          `Salio linalotarajiwa ni TZS ${expected.toLocaleString()}, lakini TZS ${collected.toLocaleString()} imeingizwa.`,
        );
      }
      const codAgentId = handlerAgent?.id ?? null;
      const codCompanionUpdate = {
        codBalanceCollected: true,
        codBalanceCollectedByAgentId: codAgentId,
        codBalanceCollectedAt: new Date(),
        paymentStatus: OrderPaymentStatus.PAID,
      };

      // COD is not free to run — collecting cash/mobile money at the door
      // is real extra risk and work for the delivering agent, on top of
      // Kentexa's ordinary marketplace commission (already deducted into
      // order.sellerAmount at order-creation time, from the FULL price —
      // untouched here). This new fee applies only to the cash actually
      // collected in person (`collected`), never the upfront portion
      // already paid through Kentexa's own gateway. See cod-policy.config.
      const codHandlingFee = parseFloat(
        ((collected * COD_HANDLING_FEE_PERCENT) / 100).toFixed(2),
      );
      const kentexaHandlingShare = parseFloat(
        ((codHandlingFee * COD_HANDLING_FEE_KENTEXA_SHARE_PERCENT) / 100).toFixed(2),
      );
      const agentHandlingShare = parseFloat(
        (codHandlingFee - kentexaHandlingShare).toFixed(2),
      );
      // A shipment created via SellerShipment.js (Manual Sale "Ship It", or
      // a shipment made directly on that form) follows the ZERO FEE RULE
      // above: the buyer and seller settle the product price themselves,
      // off-platform — Kentexa never holds or pays out order.sellerAmount
      // (deliberately 0 for these). Crediting the Wallet here as if
      // Kentexa held that money would be wrong (order.sellerAmount is 0,
      // so it would credit a NEGATIVE amount). For these orders Kentexa's
      // only real stake in the collected cash is its own handling-fee
      // share — the rest passes from the agent straight to the seller in
      // the real world, exactly as the base product price already does.
      const isManuallyArrangedOrder = order.source === OrderSource.SELLER_SHIPMENT;

      const sellerNetAfterCodFee = parseFloat(
        (Number(order.sellerAmount || 0) - codHandlingFee).toFixed(2),
      );

      if (!isManuallyArrangedOrder && order.seller?.id) {
        // S0/I2G: route through the canonical release so the wallet credit,
        // the escrow/payout release state, and these companion facts commit
        // atomically in ONE transaction — never a separate, uncoordinated
        // write (as before) followed by an independent money-routing call
        // that could succeed or fail on its own. `amount` is an explicit
        // override, not order.sellerAmount: the real payout here is net of
        // a COD handling fee only knowable once the agent reports what was
        // physically collected, so it can differ from the gross
        // order.sellerAmount OrderReleaseService would otherwise derive —
        // order.sellerAmount itself is left untouched (still the gross
        // entitlement for historical/display purposes).
        //
        // Deliberately NOT caught here. A BLOCKED/failed release (durably
        // recorded by releaseSellerProceeds itself — never a Personal-wallet
        // fallback) must abort this ENTIRE delivery transition, not just the
        // financial half of it: parcel status, buyerConfirmed, and the COD
        // companion facts all stay uncommitted together with it, so a retry
        // of the same request is what re-attempts everything atomically,
        // rather than the request "succeeding" with the parcel marked
        // DELIVERED while the seller was never actually paid.
        await this.orderRelease.releaseSellerProceeds({
          orderId: order.id,
          source: 'COD_DELIVERY',
          amount: sellerNetAfterCodFee,
          orderUpdate: codCompanionUpdate,
        });
      } else {
        // SELLER_SHIPMENT (ZERO FEE RULE): no escrow was ever held for these
        // orders and no seller-proceeds release applies — preserved exactly
        // as before, a plain companion write with no money-routing involved.
        await this.orderRepo.update(order.id, codCompanionUpdate as any);
      }

      // Attributed to whichever agent actually handled this delivery —
      // reuses the same live-summed field the dashboard already trusts
      // over SuperAgent.totalEarnings (see getDashboard()'s own comment).
      // Applies regardless of order source — the agent earns this cut
      // either way.
      if (agentHandlingShare > 0) {
        await this.parcelRepo
          .increment({ id: parcel.id }, 'superAgentEarnings', agentHandlingShare)
          .catch((e) => console.error('COD agent earnings credit failed (non-critical):', e.message));
      }

      // The agent is now physically holding `collected` cash that isn't
      // theirs. For a Kentexa-mediated order (online marketplace), the
      // Wallet credit above already "promised" the seller their share, so
      // the agent owes the FULL amount back to Kentexa until remitted
      // (see recordCodCashRemittance()). For a manually-arranged order,
      // only Kentexa's own handling-fee share is actually owed to
      // Kentexa — the rest goes straight from the agent to the seller,
      // never touching Kentexa's books, matching the ZERO FEE RULE.
      const codCashLiability = isManuallyArrangedOrder ? kentexaHandlingShare : collected;
      if (handlerAgent?.id && codCashLiability > 0) {
        await this.superAgentRepo
          .increment({ id: handlerAgent.id }, 'codCashHeld', codCashLiability)
          .catch((e) => console.error('COD cash-held tracking failed (non-critical):', e.message));
      }

      await this.invoicesService
        .recordCodBalanceCollected(order, Number(order.totalAmount || 0))
        .catch((e) => console.error('COD receipt generation failed (non-critical):', e.message));

      this.activityEvents.record({
        eventType: 'COD_BALANCE_COLLECTED',
        category: ActivityCategory.PAYMENT,
        actorId: user.id,
        actorType: 'super_agent',
        relatedUserId: order.seller?.id ?? null,
        targetType: 'order',
        targetId: order.id,
        metadata: {
          trackingNumber,
          amountCollected: collected,
          codHandlingFee,
          kentexaHandlingShare,
          agentHandlingShare,
          sellerNetCredited: isManuallyArrangedOrder ? null : sellerNetAfterCodFee,
          manuallyArranged: isManuallyArrangedOrder,
        },
      });
    }

    let trackingSavedInTransaction = dto.status === ParcelStatus.RECEIVED_AT_HUB ||
      dto.status === ParcelStatus.ARRIVED_AT_HUB;
    if (!trackingSavedInTransaction) {
      if ((parcel.buyerRequestedDelivery !== true &&
          [ParcelStatus.ARRIVED_AT_HUB, ParcelStatus.AWAITING_BUYER].includes(parcel.status)) ||
          [ParcelStatus.OUT_FOR_DELIVERY, ParcelStatus.DELIVERED].includes(dto.status)) {
        // A receiving hub's old status sheet must not overwrite a recipient
        // handover (or append newer but stale tracking) after the code-gated
        // transaction consumes the Parcel. Keep status and tracking together.
        await this.dataSource.transaction(async manager => {
          await manager.query('SELECT id FROM public.parcel WHERE id=$1 FOR UPDATE', [parcel.id]);
          const current = await manager.getRepository(Parcel).findOne({ where: { id: parcel.id } });
          if (!current || current.status !== parcel.status ||
              (current.localAgentId != null &&
                [ParcelStatus.OUT_FOR_DELIVERY, ParcelStatus.DELIVERED].includes(dto.status)) ||
              ([ParcelStatus.OUT_FOR_DELIVERY, ParcelStatus.DELIVERED].includes(dto.status) &&
               current.buyerRequestedDelivery !== true)) {
            throw new ConflictException('Parcel handover changed; refresh its status');
          }
          await manager.getRepository(Parcel).update(parcel.id, updates);
          await manager.getRepository(ParcelTracking).insert({
            parcel, status: dto.status, city: dto.city,
            note: dto.note || this.statusLabel(dto.status, dto.city),
            updatedBy: handlerAgent?.businessName || user.name || 'Super Agent',
            handlerPhone: handlerAgent?.phone || user.phone || null,
            handlerLocation: handlerAgent?.address || dto.city,
            handlerType: 'super_agent',
          });
        });
        trackingSavedInTransaction = true;
      } else {
        await this.parcelRepo.update(parcel.id, updates);
      }
    }

    // Add tracking history event
    await this.addTrackingEvent(
      parcel,
      dto.status,
      dto.city,
      dto.note || this.statusLabel(dto.status, dto.city),
      handlerAgent?.businessName || user.name || 'Super Agent',
      {
        phone: handlerAgent?.phone || user.phone || undefined,
        location: handlerAgent?.address || dto.city,
        type: 'super_agent',
      },
      trackingSavedInTransaction,
    );

    // ── SMS to buyer/recipient on key status changes ──────────────────────
    const buyerPhone = (parcel as any).buyerPhone || parcel.order?.buyer?.phone;
    const recipientName =
      (parcel as any).recipientName || parcel.order?.buyer?.name || 'Mteja';
    const destCity = (parcel as any).destinationCity || '';

    if (buyerPhone) {
      // Only send SMS for action-required moments — saves cost
      // ARRIVED_AT_HUB: buyer needs to decide pickup vs delivery
      // DELIVERED: order complete confirmation
      const arrivalHub =
        (parcel as any).destinationSuperAgent || parcel.superAgent || null;
      const arrivalBrand = smsSafeName(arrivalHub?.businessName) || 'KenteXa Network';
      const arrivalAddressLine = arrivalHub?.address
        ? `Mahali: ${arrivalHub.address}`
        : null;
      const arrivalPhoneLine = arrivalHub?.phone
        ? `Simu ya ofisi: ${arrivalHub.phone}`
        : null;
      const originHub = parcel.superAgent || null;
      const originBrand = smsSafeName(originHub?.businessName) || 'KenteXa Network';
      const declaredValueLine = (parcel as any).declaredValue
        ? ` wenye thamani ya TZS ${Number((parcel as any).declaredValue).toLocaleString()}`
        : '';
      const customerNumber = customerParcelNumber(parcel);
      const trackRef = customerTrackRef(parcel);
      const smsMap: Partial<Record<ParcelStatus, string>> = {
        // Origin hub physically has the parcel now — the seller-shipment
        // equivalent of createOfflineIntercityOrder's own "received" SMS
        // (that flow sends its own at creation since status starts here
        // already; a seller_shipment parcel starts at PENDING and only
        // reaches this status later, via this generic endpoint).
        [ParcelStatus.RECEIVED_AT_HUB]:
          `${originBrand}\n\n` +
          `Habari ${recipientName}! Mzigo wako (${customerNumber})${declaredValueLine} umepokelewa ofisini. ` +
          `Unaendelea na hatua za usafirishaji.\n\n` +
          `Fuatilia: ${FRONTEND_URL}/?track=${trackRef}\n\n` +
          `Verified by Kentexa`,

        [ParcelStatus.ARRIVED_AT_HUB]:
          `${arrivalBrand}\n\n` +
          `Habari ${recipientName}! Kifurushi chako (${customerNumber}) ` +
          `kimefika ${dto.city}. Ingia KenteXa kuchagua: chukua mwenyewe au omba delivery.\n\n` +
          [arrivalAddressLine, arrivalPhoneLine].filter(Boolean).join('\n') +
          (arrivalAddressLine || arrivalPhoneLine ? '\n\n' : '') +
          `Fuatilia: ${FRONTEND_URL}/?track=${trackRef}\n\n` +
          `Verified by Kentexa`,

        [ParcelStatus.DELIVERED]:
          order?.paymentMethod === OrderPaymentMethod.COD
            ? `${arrivalBrand}\n\n` +
              `✅ Kifurushi chako (${customerNumber}) kimefikishwa. ` +
              `Malipo ya TZS ${Number(order.codRemainingBalance || 0).toLocaleString()} yamethibitishwa. Risiti yako ya kidigitali imeandaliwa.\n\n` +
              `Asante kwa kutumia KenteXa! 🎉`
            : `${arrivalBrand}\n\n` +
              `✅ Kifurushi chako (${customerNumber}) kimefikishwa. ` +
              `Asante kwa kutumia KenteXa! 🎉`,
      };
      if (smsMap[dto.status]) {
        await this.smsService
          .sendSms(buyerPhone, withOfficePhone(smsMap[dto.status]!, dto.status === ParcelStatus.RECEIVED_AT_HUB ? originHub : arrivalHub))
          .catch((e) => console.warn('SMS failed:', e.message));
      }
    }

    // ── SMS to seller — RECEIVED_AT_HUB only, not every status change ─────
    // The seller needs to know their goods actually reached the Super
    // Agent; later transit/arrival/delivery updates are the buyer's
    // concern, not something the seller needs a text for.
    if (dto.status === ParcelStatus.RECEIVED_AT_HUB) {
      const sellerPhone = (parcel as any).seller?.phone;
      if (sellerPhone) {
        const originHub = parcel.superAgent || null;
        const originBrand = smsSafeName(originHub?.businessName) || 'KenteXa Network';
        const declaredValueLine = (parcel as any).declaredValue
          ? ` wenye thamani ya TZS ${Number((parcel as any).declaredValue).toLocaleString()}`
          : '';
        this.smsService
          .sendSms(
            sellerPhone,
            withOfficePhone(`${originBrand}\n\n` +
              `Mzigo ${customerParcelNumber(parcel)}${declaredValueLine} umepokelewa ofisini na unaendelea kusafirishwa.\n\n` +
              `Verified by Kentexa`, originHub),
          )
          .catch((e) => console.warn('Seller received SMS failed:', e?.message));
      }
    }

    // ── When parcel arrives at hub — notify local agents in that city ─────
    // This covers BOTH the final destination AND any transit hub.
    // At a transit hub the parcel will be re-dispatched by the local Super Agent.
    // At the final destination local agents get notified to claim for last-mile.
    if (dto.status === ParcelStatus.ARRIVED_AT_HUB) {
      const isFinalDestination = dto.city === destCity;

      if (isFinalDestination) {
        // Notify local delivery agents to claim the parcel
        // Only online agents receive the broadcast — offline agents opted out
        try {
          const localAgents = await this.agentRepo.find({
            where: {
              city: dto.city,
              status: 'approved' as any,
              isOnline: true,
            },
            relations: { user: true },
          });

          // If no online agents found, fall back to ALL approved agents in city
          // so the parcel is never stranded with no one notified
          const agentsToNotify =
            localAgents.length > 0
              ? localAgents
              : await this.agentRepo.find({
                  where: { city: dto.city, status: 'approved' as any },
                  relations: { user: true },
                });

          // Agent sees new job in dashboard (no SMS — cost saving)

          if (agentsToNotify.length > 0) {
            await this.addTrackingEvent(
              parcel,
              dto.status,
              dto.city,
              `Mawakala ${agentsToNotify.length} wamearifiwa katika ${dto.city}`,
              'System',
            );
          }
        } catch (e) {
          console.warn('Local agent notification failed:', e.message);
        }
      } else {
        // Transit hub — the parcel is passing through, not final stop
        // Add a clear transit event so buyer sees it in tracking
        await this.addTrackingEvent(
          parcel,
          dto.status,
          dto.city,
          `Imefika kituo cha ${dto.city} (transit) — itaendelea kwenda ${destCity}`,
          user.name || 'Super Agent',
        );
      }
    }

    return { message: 'Hali imesasishwa', trackingNumber, status: dto.status };
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SELLER SHIPMENT METHODS
  // Seller creates a shipment for any offline sale (WhatsApp, cash, Instagram)
  // Shipping goes through KenteXa Super Agent network. Same founding-pilot
  // billing model as Super Agents: the first 50 manual shipments are free,
  // then each one accrues SellerProfile.platformFeePerOrder onto
  // outstandingBalance — no upfront per-order payment required before the
  // shipment/tracking can proceed.
  // ══════════════════════════════════════════════════════════════════════════

  /**
   * I2G exact billing-profile resolution. Only a seller RoleContext carries billing: the
   * SellerProfile is the one the acting role is bound to, and it must belong to this user and
   * to the SAME Business as the context (a Business role -> that Business's SellerProfile; an
   * unbound legacy role -> the legacy SellerProfile). Any mismatch fails closed -- there is no
   * fallback to a user-only lookup. Non-seller callers (admin/manager acting) have no billing.
   */
  private async resolveBillingSellerProfile(seller: User, scope?: SellerScope): Promise<SellerProfile | null> {
    if (!scope || scope.profileType !== 'seller_profile' || scope.profileId == null) return null;
    const profile = await this.sellerProfileRepo.findOne({ where: { id: scope.profileId } });
    if (!profile || profile.userId !== seller.id || (profile.businessId ?? null) !== (scope.businessId ?? null)) {
      throw new ConflictException({ code: 'BILLING_PROFILE_MISMATCH', message: 'BILLING_PROFILE_MISMATCH' });
    }
    return profile;
  }

  /**
   * The boda fee a COD buyer pays on delivery: the seller's own figure when given,
   * otherwise the KenteXa Dar boda fee (seller's address -> delivery address).
   * Outside Dar there is no default, so the seller must enter it.
   */
  private async resolveCodBodaFee(
    dto: { bodaFee?: number; destinationCity: string; originCity: string; deliveryAddress: string },
    sellerProfile: SellerProfile | null,
  ): Promise<number> {
    if (dto.bodaFee !== undefined && dto.bodaFee !== null && String(dto.bodaFee).trim() !== '') {
      const fee = Number(dto.bodaFee);
      if (!Number.isFinite(fee) || fee < 0 || fee > 1_000_000) throw new BadRequestException(COD_MESSAGES.badBodaFee);
      return Math.round(fee);
    }
    if (this.bodaFees && isDarEsSalaam(dto.destinationCity)) {
      // Dar zone fee; an area the zone table does not know is typed by the seller (never guessed).
      const zoneFee = await this.bodaFees.feeBetween(await this.shopZonePlace(sellerProfile?.userId ?? (sellerProfile as any)?.user?.id, sellerProfile?.address || dto.originCity || null), dto.deliveryAddress || null);
      if (zoneFee != null) return zoneFee;
    }
    throw new BadRequestException(COD_MESSAGES.bodaFeeRequired);
  }

  /**
   * Where the boda rider collects a COD parcel: a KenteXa place the seller picked,
   * resolved on the server (never free text), in the parcel's own city.
   */
  private async resolveCodPickup(
    dto: { pickupPlace?: { providerKey?: string; providerPlaceId?: string }; originCity: string },
    seller: User,
  ): Promise<{ snapshot: Record<string, unknown>; phone: string }> {
    const ref = dto.pickupPlace;
    const phone0 = typeof seller.phone === 'string' ? seller.phone.trim() : '';
    if (!ref?.providerKey || !ref?.providerPlaceId) {
      // Asked once (owner 2026-10-25): no place sent = the shop place of this
      // seller's last pay-on-delivery shipment in this city.
      const last = await this.lastCodPickupSnapshot(seller.id, dto.originCity);
      if (!last) throw new BadRequestException(COD_MESSAGES.pickupPlaceRequired);
      if (!phone0) throw new BadRequestException(COD_MESSAGES.sellerPhoneRequired);
      return { phone: phone0, snapshot: last };
    }
    const place = await this.locationIntelligence
      .resolve({ providerKey: ref.providerKey, providerPlaceId: ref.providerPlaceId })
      .catch(() => null);
    if (!place) throw new BadRequestException(COD_MESSAGES.pickupPlaceRequired);
    if (place.regionName && !isSameCity(place.regionName, dto.originCity)) {
      throw new BadRequestException(COD_MESSAGES.pickupPlaceOtherCity);
    }
    const phone = typeof seller.phone === 'string' ? seller.phone.trim() : '';
    if (!phone) throw new BadRequestException(COD_MESSAGES.sellerPhoneRequired);
    const snapshot = {
      city: dto.originCity, label: place.displayLabel,
      latitude: place.latitude ?? null, longitude: place.longitude ?? null,
      region: place.regionName ?? null, district: place.districtName ?? null,
      providerKey: place.providerKey, providerPlaceId: ref.providerPlaceId, resolutionMethod: place.resolutionMethod,
    };
    await this.keepSellerPickupPlace(seller.id, snapshot);
    return { phone, snapshot };
  }

  /** Keeps the seller's shop place for this city (asked once, owner 2026-11-03). Never fails a send. */
  private async keepSellerPickupPlace(userId: number, snap: Record<string, any>) {
    await this.dataSource.query(
      `INSERT INTO public.seller_pickup_place ("userId", city, label, "providerKey", "providerPlaceId", latitude, longitude, region, district, "resolutionMethod", "updatedAt")
       VALUES ($1::int, $2::varchar, $3::varchar, $4::varchar, $5::varchar, $6::float8, $7::float8, $8::varchar, $9::varchar, $10::varchar, now())
       ON CONFLICT ("userId", city) DO UPDATE SET label = EXCLUDED.label, "providerKey" = EXCLUDED."providerKey",
         "providerPlaceId" = EXCLUDED."providerPlaceId", latitude = EXCLUDED.latitude, longitude = EXCLUDED.longitude,
         region = EXCLUDED.region, district = EXCLUDED.district, "resolutionMethod" = EXCLUDED."resolutionMethod", "updatedAt" = now()`,
      [userId, String(snap.city || '').slice(0, 80), String(snap.label || '').slice(0, 200), snap.providerKey ?? null, snap.providerPlaceId ?? null,
        snap.latitude ?? null, snap.longitude ?? null, snap.region ?? null, snap.district ?? null, snap.resolutionMethod ?? null],
    ).catch(() => undefined);
  }

  /** The seller picked the shop place on the send form: resolved on the server, then kept for this city. */
  async setSellerPickupPlace(seller: User, body: { providerKey?: string; providerPlaceId?: string; city?: string }) {
    if (!body?.providerKey || !body?.providerPlaceId) throw new BadRequestException(COD_MESSAGES.pickupPlaceRequired);
    const place = await this.locationIntelligence
      .resolve({ providerKey: String(body.providerKey), providerPlaceId: String(body.providerPlaceId) })
      .catch(() => null);
    if (!place) throw new BadRequestException(COD_MESSAGES.pickupPlaceRequired);
    const city = String(body.city || place.regionName || 'Dar es Salaam');
    await this.keepSellerPickupPlace(seller.id, {
      city, label: place.displayLabel, latitude: place.latitude ?? null, longitude: place.longitude ?? null,
      region: place.regionName ?? null, district: place.districtName ?? null,
      providerKey: place.providerKey, providerPlaceId: String(body.providerPlaceId), resolutionMethod: place.resolutionMethod,
    });
    return { pickup: await this.getLastCodPickup(seller, city) };
  }

  /**
   * One shipment engine (owner 2026-10-25): the seller's engine-booked Shipment gets this
   * sale's Order, then is confirmed and started by the same activation as the send form
   * (its Parcel carries the Order: shipments.service createParcelForConfirmedShipment).
   * The sale's own facts (goods value, sale, listing) go on the Parcel. If starting fails,
   * the just-saved Order is cancelled so no order is left without its parcel.
   */
  private async startEngineShipment(order: Order, seller: User, shipmentId: number, dto: any,
    extra: { declaredValue: number; saleId: number | null; classifiedId: number | null }) {
    await this.dataSource.query(`UPDATE public.shipment SET "orderId" = $2 WHERE id = $1 AND "orderId" IS NULL`, [shipmentId, order.id]);
    let activated: any;
    try {
      activated = await this.shipmentActivation!.confirmAndActivate(seller.id, shipmentId, dto.confirm || {});
    } catch (e) {
      await this.dataSource.query(`UPDATE public.shipment SET "orderId" = NULL WHERE id = $1 AND "orderId" = $2`, [shipmentId, order.id]).catch(() => undefined);
      await this.orderRepo.update(order.id, { status: OrderStatus.CANCELLED } as any).catch(() => undefined);
      throw e;
    }
    const parcelId = Number(activated?.parcel?.id);
    const parcel = parcelId ? await this.parcelRepo.findOne({ where: { id: parcelId } }) : null;
    if (!parcel) throw new ConflictException('The parcel for this shipment is missing');
    await this.parcelRepo.update(parcel.id, {
      declaredValue: extra.declaredValue, saleId: extra.saleId, classifiedId: extra.classifiedId,
      description: dto.description || parcel.description, deliveryAddress: dto.deliveryAddress || parcel.deliveryAddress,
    } as any);
    return { parcel, transitCity: null, expectedArrival: '', estimatedDays: null, nextAction: activated?.nextAction ?? null };
  }

  /** The shop place of this seller's last pay-on-delivery boda pickup in this city, or null. */
  private async lastCodPickupSnapshot(sellerUserId: number, city: string): Promise<Record<string, unknown> | null> {
    // The shop place the seller set (kept per city, owner 2026-11-03), then the last COD pickup.
    const saved: any[] = await this.dataSource.query(
      `SELECT city, label, "providerKey", "providerPlaceId", latitude, longitude, region, district, "resolutionMethod"
         FROM public.seller_pickup_place WHERE "userId" = $1::int ORDER BY "updatedAt" DESC`, [sellerUserId]).catch(() => []);
    const mine = saved.find((r) => isSameCity(String(r.city || r.region || ''), city));
    if (mine) return { ...mine };
    const rows: any[] = await this.dataSource.query(
      `SELECT "originSnapshot" AS snap FROM public.parcel_pickup_task
        WHERE "requestedByUserId" = $1 AND "servicePath" = 'direct_delivery'
          AND COALESCE("originSnapshot"->>'label', '') <> ''
        ORDER BY id DESC LIMIT 5`, [sellerUserId]).catch(() => []);
    for (const r of rows) {
      const snap = r?.snap && typeof r.snap === 'object' ? r.snap : null;
      if (snap && isSameCity(String(snap.city || snap.region || ''), city)) return snap;
    }
    return null;
  }

  /**
   * For the seller's form: the boda fee KenteXa would set for a COD delivery to this
   * address (Dar rate card, from the seller's shop), or null when it cannot (outside
   * Dar the seller types it). The same rule as resolveCodBodaFee.
   */
  async previewCodBodaFee(seller: User, toAddress: string, toCity: string): Promise<number | null> {
    if (!this.bodaFees || !isDarEsSalaam(toCity)) return null;
    const [sp] = await this.dataSource.query(
      `SELECT address FROM public.seller_profile WHERE "userId" = $1 ORDER BY id ASC LIMIT 1`, [seller.id]).catch(() => []);
    return this.bodaFees.feeBetween(await this.shopZonePlace(seller.id, sp?.address || toCity || null), toAddress || null).catch(() => null);
  }

  /**
   * Where the boda starts for the Dar zone fee (owner 2026-11-08: "Hatukutambua Keko"): the shop
   * place the seller set (its words, else the nearest ward to its point), else the profile address.
   */
  private async shopZonePlace(userId: number | null | undefined, fallback: string | null): Promise<string | null> {
    if (!userId) return fallback;
    const snap: any = await this.lastCodPickupSnapshot(Number(userId), 'Dar es Salaam').catch(() => null);
    if (snap) {
      const byWords = darMatch(String(snap.label || ''));
      if (byWords) return byWords.place;
      const near = await nearestDarPlace(this.dataSource, geoPoint(snap.latitude, snap.longitude));
      if (near) return near.place;
    }
    return fallback;
  }

  /** For the seller's form: the shop place the boda will use unless changed. */
  async getLastCodPickup(seller: User, city: string) {
    const snap = await this.lastCodPickupSnapshot(seller.id, String(city || 'Dar es Salaam'));
    if (!snap) return null;
    // The place reference and point, when kept: the engine journey starts at the shop.
    const ref = snap.providerKey && snap.providerPlaceId ? { providerKey: String(snap.providerKey), providerPlaceId: String(snap.providerPlaceId) } : null;
    const lat = Number(snap.latitude); const lng = Number(snap.longitude);
    return {
      label: String(snap.label), city: snap.city ?? null, placeRef: ref,
      point: Number.isFinite(lat) && Number.isFinite(lng) && snap.latitude != null ? { latitude: lat, longitude: lng } : null,
    };
  }

  async createSellerShipment(
    seller: User,
    dto: {
      classifiedId?: number;
      description: string;
      weightKg?: number;
      parcelSize?: string;
      recipientName: string;
      recipientPhone: string;
      destinationCity: string;
      deliveryAddress: string;
      regionId?: number;
      regionName?: string;
      districtId?: number;
      districtName?: string;
      wardId?: number;
      wardName?: string;
      originCity: string;
      transportMethod: string;
      busCompany?: string;
      busTicketNumber?: string;
      busDeparture?: string;
      courierName?: string;
      courierTrackingRef?: string;
      needsCollection?: boolean;
      notes?: string;
      // Product/price info from SellerShipment form
      totalValue?: number;
      items?: Array<{
        name: string;
        qty: number;
        price: number;
        weight?: number;
      }>;
      // Which CommerceProfile (personal vs a specific business) this
      // shipment was sent as — same pattern as Product/Classified/Service.
      // Without this, Parcel.senderName always fell back to seller.name
      // (the account's PERSONAL name), so a shipment sent while a business
      // profile was active still showed the owner's personal name as the
      // sender everywhere the tracking data is displayed.
      commerceProfileId?: number;
      // Manual-order payment confirmation — the customer who actually paid
      // the seller, which is NOT always the same person as the parcel's
      // recipient (e.g. a buyer paying for a gift shipped to someone else).
      // Defaults to recipientName/recipientPhone when omitted, preserving
      // the original single-person behavior.
      buyerName?: string;
      buyerPhone?: string;
      paymentMethod?: string; // cash | mobile_money | bank | other
      // Seller's explicit choice from the nearby-hubs picker — previously
      // this method always silently auto-matched by exact city name with
      // no way for the seller to see or choose WHICH Super Agent would
      // actually handle it, or verify their location first.
      destinationSuperAgentId?: number;
      // Set when this shipment continues an already-completed POS/Manual
      // sale (customer paid at the counter but wasn't there to take it) —
      // see the "Ship It" button on the POS receipt screen. When present,
      // this skips re-collecting/re-confirming payment (already happened
      // at the point of sale) and links the resulting parcel back to it.
      saleId?: number;
      // Cash on Delivery for a shipment created directly on this form
      // (no linked Sale) — the seller declares the buyer hasn't paid in
      // full yet. Ignored when saleId is set, since a linked Sale's own
      // isCod/balanceDue is the authoritative source in that case.
      isCod?: boolean;
      codAmountPaid?: number; // what the buyer has already paid, if anything
      // COD only: the boda delivery fee the buyer pays on delivery. Defaults to the
      // KenteXa Dar boda fee; the seller may change it. Kept on the Parcel's own
      // last-mile fee (agreedDeliveryFee), never in the seller's payout or fees.
      bodaFee?: number;
      // COD only: where the boda rider collects the parcel (the seller's shop), a
      // KenteXa place picked on the map; resolved on the server.
      pickupPlace?: { providerKey?: string; providerPlaceId?: string };
      // One shipment engine (2026-10-25): the Shipment the seller's form booked through
      // the engine (offer -> journey -> POST /shipments, not yet confirmed). This sale is
      // attached to it, then it is confirmed and started like every other shipment.
      shipmentId?: number;
      confirm?: { originHubId?: number; destinationHubId?: number; requestOriginHub?: boolean; requestDestinationHub?: boolean };
    },
    scope?: SellerScope,
  ) {
    // Verify the linked Sale up front — before anything else gets created —
    // so a bad/foreign saleId fails cleanly instead of leaving an orphaned
    // Order/Parcel behind.
    let linkedSale: Sale | null = null;
    if (dto.saleId) {
      linkedSale = await this.saleRepo.findOne({ where: { id: dto.saleId } });
      if (!linkedSale || linkedSale.sellerId !== seller.id) {
        throw new NotFoundException('Sale not found');
      }
      // I2G: same-owner Business B can never ship Business A's sale.
      assertResourceInBusinessScope(scope, (linkedSale as any).workspaceId);
      if (linkedSale.status !== SaleStatus.COMPLETED) {
        throw new BadRequestException('Only a completed sale can be shipped');
      }
    }

    // The engine Shipment, checked before anything is saved: the seller's own, not yet
    // confirmed, not already carrying an order. Pay-on-delivery rides only on an agent's
    // direct delivery (that job carries the buyer's code and collects the cash).
    let engineShipment: { id: number; direct: boolean } | null = null;
    if (dto.shipmentId != null) {
      if (!this.shipmentActivation) throw new BadRequestException('Huduma hii bado haijawashwa. Jaribu tena baadaye.');
      const [s] = await this.dataSource.query(
        `SELECT id, "requestedByUserId", status::text AS status, "orderId", "journeySelectionId" FROM public.shipment WHERE id = $1`,
        [Number(dto.shipmentId)]);
      if (!s || Number(s.requestedByUserId) !== seller.id) throw new NotFoundException('Shipment not found');
      if (s.status !== 'pending' || s.orderId != null) throw new ConflictException('Usafiri huu umeshatumika. Chagua usafiri tena.');
      const legs: any[] = s.journeySelectionId == null ? [] : await this.dataSource.query(
        `SELECT type, "executionRequirements"->>'servicePath' AS path FROM public.journey_leg WHERE "journeySelectionId" = $1 ORDER BY sequence ASC`,
        [s.journeySelectionId]);
      engineShipment = { id: Number(s.id), direct: legs.length > 0 && !legs.some((l) => l.type === 'transport') && legs[0].path === 'direct_delivery' };
    }

    // Billing applies only to actual sellers — an ADMIN/MANAGER/SUPER_AGENT
    // acting on this route (all allowed by the controller's role guard)
    // won't have a SellerProfile, so there's nothing to gate or charge.
    // I2G: the billing SellerProfile is resolved from the EXACT acting context (its own role's
    // SellerProfile), never by a user-only lookup (a user can own several SellerProfiles).
    const sellerProfile = await this.resolveBillingSellerProfile(seller, scope);

    // Business identity first, never the raw personal account name — a
    // seller acting in a seller-only flow should never show as their
    // personal profile just because no commerceProfileId happened to be
    // sent (e.g. the frontend's active-profile toggle was on "personal"
    // at the time). CommerceProfile.displayName, when resolved below,
    // still wins over storeName — it's the more specific, deliberately
    // chosen identity for whichever profile was actually active.
    let senderDisplayName = (seller as any).storeName || seller.name;
    // I2G: the displayed sender is the RoleContext's actor profile, never the client's commerceProfileId.
    if (scope?.commerceProfileId) {
      const profile = await this.commerceProfiles
        .findById(scope.commerceProfileId)
        .catch(() => null);
      if (profile?.displayName) senderDisplayName = profile.displayName;
    }

    // Founding-pilot free-order check — same principle as
    // createOfflineIntercityOrder(): computed once per created parcel,
    // never re-run on a retry. No SellerProfile (e.g. admin acting) means
    // no billing at all — not free, not charged, simply not applicable.
    // Ada ya KenteXa (owner approved 2026-11-03): a seller's own sale is free; the ofisi
    // that ships it pays (KentexaFeeService), so nothing is charged to the seller here.
    const platformFeeCharged = 0;
    const platformFeeWaived = 0;

    // Thamani ya Mzigo for this flow — a linked completed Sale's own
    // recorded subtotal (the actual POS transaction, before discount) beats
    // a hand-typed totalValue/items estimate when one exists; otherwise
    // fall back to what the seller entered. Computed once and reused for
    // both the synthetic Order (existing behavior) and the Parcel snapshot
    // (new) rather than letting the two ever disagree.
    const computedGoodsValue =
      Number(linkedSale?.subtotal) ||
      Number(dto.totalValue) ||
      dto.items?.reduce((s, i) => s + (i.price || 0) * (i.qty || 1), 0) ||
      0;
    if (computedGoodsValue <= 0) {
      throw new BadRequestException(
        'Thamani ya mzigo inahitajika — jaza bei ya bidhaa au chagua mauzo yaliyokamilika',
      );
    }

    // Cash on Delivery for this shipment — either inherited from a linked
    // POS/Manual Sale (isCod toggle there), or declared directly on this
    // form when creating a shipment from scratch (no linked Sale at all).
    // Either way, "Ship It"/direct creation must not silently mark the
    // resulting Order fully paid when money is still outstanding, or the
    // Super Agent handling delivery would never know to collect a balance
    // (see updateParcelStatus()'s own COD-collection block, which only
    // triggers for paymentMethod === COD).
    const saleAmountPaid = Number(linkedSale?.amountPaid || 0);
    const saleBalanceDue = Number(linkedSale?.balanceDue || 0);
    const directAmountPaid = !linkedSale && dto.isCod ? Number(dto.codAmountPaid || 0) : 0;
    const directBalanceDue = !linkedSale && dto.isCod
      ? Math.max(0, parseFloat((computedGoodsValue - directAmountPaid).toFixed(2)))
      : 0;
    if (!linkedSale && dto.isCod && directAmountPaid > computedGoodsValue) {
      throw new BadRequestException(
        'Kiasi kilicholipwa hakiwezi kuzidi thamani ya mzigo',
      );
    }
    const codUpfrontAmount = linkedSale ? saleAmountPaid : directAmountPaid;
    const codRemainingBalance = linkedSale ? saleBalanceDue : directBalanceDue;
    const isCodSale = linkedSale
      ? !!linkedSale.isCod && saleBalanceDue > 0
      : !!dto.isCod && directBalanceDue > 0;

    // COD (owner 2026-10-22): never a fully paid sale, within one city only (a boda
    // delivers it), and the buyer's one text shows goods + the boda fee set here.
    if (!linkedSale && dto.isCod && directBalanceDue <= 0) {
      throw new BadRequestException(COD_MESSAGES.fullyPaid);
    }
    let codBodaFee: number | null = null;
    let codPickup: { snapshot: Record<string, unknown>; phone: string } | null = null;
    if (isCodSale) {
      if (!isSameCity(dto.originCity, dto.destinationCity)) throw new BadRequestException(COD_MESSAGES.intercity);
      codBodaFee = await this.resolveCodBodaFee(dto, sellerProfile);
      if (engineShipment && !engineShipment.direct) {
        throw new BadRequestException('Kulipa ukipokea kunafanya kazi na wakala wa karibu tu. Chagua "Wakala wa karibu".');
      }
      // Engine booking: the agent job comes from the journey (origin = the seller's shop).
      if (!engineShipment) codPickup = await this.resolveCodPickup(dto, seller);
    }

    const order = (await this.orderRepo.save(
      this.orderRepo.create({
        source: OrderSource.SELLER_SHIPMENT as any,
        seller: { id: seller.id } as any,
        // I2G creation authority: the acting Business workspace from the RoleContext scope
        // (a linked Sale must already be in it); NULL for legacy/Personal/delegated contexts.
        workspaceId: ownershipFlag('ORDER_WORKSPACE_STAMP') ? (scope?.workspaceId ?? null) : null,
        manualBuyerName: dto.recipientName,
        manualBuyerPhone: dto.recipientPhone,
        manualProductName: dto.description,
        deliveryAddress: dto.deliveryAddress,
        phone: dto.recipientPhone,
        quantity: dto.items?.reduce((s, i) => s + (i.qty || 1), 0) || 1,
        totalAmount: computedGoodsValue,
        baseAmount: computedGoodsValue,
        // ── ZERO FEE RULE FOR MANUAL SHIPMENTS ─────────────────────────────
        // Same rule as createOnBehalf: the buyer already paid the seller
        // directly (offline sale) — KenteXa never holds this money, so
        // there's no platform commission and no payout owed. The TZS 1,000
        // tracking fee is a separate, already-paid charge (see
        // /payments/invoice/pay, purpose: 'platform_tracking_fee') — it is
        // not deducted from a payout here. Unaffected by the COD split
        // below — this policy is about commission, not payment status.
        platformFeeAmount: 0,
        sellerAmount: 0,
        paymentMethod: isCodSale ? OrderPaymentMethod.COD : OrderPaymentMethod.ONLINE,
        // Non-COD: buyer already paid the seller directly in full (offline
        // sale) — "paid" from creation, not pending, or it silently never
        // counts toward the seller's dashboard revenue total (which only
        // sums paymentStatus === 'paid'). COD: only the amount the seller
        // actually recorded as collected so far is settled — the rest is
        // still owed, tracked the same way an online COD order is.
        paymentStatus: isCodSale ? OrderPaymentStatus.UPFRONT_PAID : ('paid' as any),
        codUpfrontAmount: isCodSale ? codUpfrontAmount : null,
        codRemainingBalance: isCodSale ? codRemainingBalance : null,
        codTermsAcceptedAt: isCodSale ? new Date() : null,
        status: 'preparing' as any,
        shippingMethod: dto.transportMethod || 'super_agent',
        notes: dto.notes || null,
        createdByUserId: seller.id,
      } as any),
    )) as any;

    // KTX-ORD-{id} — same convention every other order-creation path uses
    // (orders.service.ts, createOfflineIntercityOrder, classifieds.service.ts).
    // This used to stamp "KTX-SHP-{id}" instead, which broke the "one
    // Kentexa Order ID" rule: the buyer's own payment-confirmation SMS
    // below showed a different-looking number than every other order type,
    // and a Super Agent searching by the canonical KTX-ORD- number a
    // seller might read off the order screen would never find it.
    const trackingNumber = `KTX-ORD-${order.id}`;
    await this.orderRepo.update(order.id, { trackingNumber });

    // Notify seller (confirmation of their own action — useful for batch tracking)
    try {
      await this.inAppNotif.shipmentCreatedById(
        null, // buyerId - buyer may not have KenteXa account
        trackingNumber,
        dto.description || 'Bidhaa',
      );
    } catch {
      /* non-critical */
    }

    // ── Auto-create/update BusinessCustomer record ────────────────────────
    // This ensures manual shipments show in "Wateja Wangu" with correct order count
    try {
      await this.businessCustomerService.upsertFromOrder({
        sellerId: seller.id,
        userId: null, // manual order — buyer may not have KenteXa account
        name: dto.recipientName || 'Mteja',
        phone: dto.recipientPhone || null,
        address: dto.deliveryAddress || null,
        regionId: dto.regionId || null,
        region: dto.regionName || null,
        districtId: dto.districtId || null,
        district: dto.districtName || null,
        wardId: dto.wardId || null,
        ward: dto.wardName || null,
        orderAmount: 1000, // platform fee for manual shipment
        channel: 'manual',
      });
    } catch (e) {
      console.error(
        'BusinessCustomer upsert failed (non-critical):',
        e.message,
      );
    }

    const parcelResult: { parcel: Parcel; transitCity: string | null; expectedArrival: string; estimatedDays: number | null; nextAction?: any } = engineShipment
      ? await this.startEngineShipment(order, seller, engineShipment.id, dto, {
          declaredValue: computedGoodsValue, saleId: linkedSale?.id ?? null, classifiedId: dto.classifiedId ?? null,
        })
      : await this.createParcelForOrder(order, seller, null, {
      trackingNumber,
      source: 'seller_shipment',
      senderName: senderDisplayName,
      senderPhone: seller.phone,
      originCity: dto.originCity,
      destinationCity: dto.destinationCity,
      destinationSuperAgentId: dto.destinationSuperAgentId,
      transportMethod: dto.transportMethod,
      deliveryAddress: dto.deliveryAddress,
      recipientName: dto.recipientName,
      recipientPhone: dto.recipientPhone,
      description: dto.description,
      weightKg: dto.weightKg,
      parcelSize: dto.parcelSize,
      declaredValue: computedGoodsValue,
      declaredValueSource: linkedSale ? 'linked_sale' : 'seller_declared',
      classifiedId: dto.classifiedId,
      saleId: linkedSale?.id,
      busCompany: dto.busCompany,
      busTicketNumber: dto.busTicketNumber,
      courierName: dto.courierName,
      courierTrackingRef: dto.courierTrackingRef,
      trackingEventNote: 'Agizo limeundwa.',
      trackingEventActorName: seller.name || 'Muuzaji',
      trackingEventHandlerInfo: {
        phone: seller.phone || undefined,
        location: dto.originCity || undefined,
        type: 'system',
      },
    });
    const { parcel, transitCity, expectedArrival: expectedArrivalStr, estimatedDays } = parcelResult;
    // The database gives the waybill on insert; the insert does not return it.
    const [storedNumbers] = await this.dataSource.query(
      `SELECT "waybillNumber", "createdAt" FROM public.parcel WHERE id = $1`, [parcel.id],
    );
    const customerNumber = customerParcelNumber({
      trackingNumber, waybillNumber: storedNumbers?.waybillNumber ?? null,
      createdAt: storedNumbers?.createdAt ?? null,
    });
    // Unchanged "Oda: KTX-ORD-…" until WAYBILL_CUSTOMER_FROM; then the waybill.
    const orderRef = customerNumber === trackingNumber ? `Oda: ${trackingNumber}` : `Mzigo: ${customerNumber}`;
    const smsSender = smsSafeName(senderDisplayName);

    // COD: the boda fee sits on the Parcel's own last-mile fee, apart from the
    // seller's payout and fees. The buyer's one text (text 1) is built from it.
    let codText: string | null = null;
    if (isCodSale && codBodaFee != null) {
      await this.parcelRepo.update(parcel.id, { agreedDeliveryFee: codBodaFee });
      // The boda job: a direct (no-hub) pickup at the seller's shop, offered to riders
      // in this city. The rider who accepts gets the buyer's text 2 sent (rider + code).
      if (codPickup) {
        const codTask = await this.dataSource.transaction(async (em) => {
          const [linked] = await em.query('SELECT "shipmentId" FROM public.parcel WHERE id=$1 FOR UPDATE', [parcel.id]);
          if (!linked?.shipmentId) throw new ConflictException('The shipment record for this parcel is missing');
          return insertSellerCodPickupTask(em, {
            parcelId: parcel.id, sellerUserId: seller.id,
            contactName: senderDisplayName || seller.name || 'Muuzaji', contactPhone: codPickup!.phone,
            originSnapshot: codPickup!.snapshot,
          });
        }).catch((e: any) => { console.warn('COD boda pickup task not created:', e?.message); return null; });
        // The seller's own partner agents hear about the job first (never throws).
        if (codTask?.id) await offerTaskToSellerPartners(this.dataSource, this.smsService, codTask.id);
      }
      codText = codText1({
        goods: codRemainingBalance, partlyPaid: codUpfrontAmount > 0, bodaFee: codBodaFee,
        lipaNamba: sellerProfile?.lipaNamba ?? null,
        shopName: smsSender || null, itemName: dto.description || null, reference: customerNumber,
      });
    }

    // Populated by whichever branch below runs — read by the receipt in
    // the return value at the bottom of this method either way.
    let buyerName: string;
    let buyerPhone: string;
    let orderAmount: number;
    let receiptNumber: string | null;
    let buyerPaymentSmsSent = false;

    if (linkedSale) {
      // Payment already happened at the point of sale (POS/Manual) — this
      // is purely a shipping step for money already collected and
      // receipted. Re-running recordManualPayment()/the payment SMS here
      // would create a second Invoice and tell the customer "payment
      // received" a second time for the same money — reuse the sale's own
      // receipt instead of minting a new one.
      //
      // But the customer still needs SOME message here — neither
      // SalesService.createSale() (the POS sale itself) nor this branch's
      // skipped payment-confirmation block sends anything, so without an
      // explicit SMS the customer gets zero communication between paying
      // at the counter and their parcel arriving. This one confirms
      // tracking is live, worded for "already paid, now shipping" instead
      // of the payment-confirmation wording used below.
      buyerName = linkedSale.customerName || dto.recipientName;
      buyerPhone = linkedSale.customerPhone || dto.recipientPhone;
      orderAmount = Number(linkedSale.total);
      receiptNumber = linkedSale.receiptNumber;
      await this.saleRepo.update(linkedSale.id, { shipmentTrackingNumber: trackingNumber });

      try {
        // A COD sale's one text (text 1) replaces the "already paid" shipping text.
        buyerPaymentSmsSent = await this.smsService.sendSms(
          buyerPhone,
          codText ??
            `Habari ${buyerName}, ${smsSender} ameanza kutuma bidhaa yako: ${dto.description} (${orderRef}).\n\n` +
              `Risiti: ${receiptNumber}\n\n` +
              `Verified by Kentexa`,
        );
      } catch (e: any) {
        console.warn('POS-linked shipment SMS failed:', e?.message);
      }

      await this.auditLog
        .record({
          actorId: seller.id,
          actorRole: 'seller',
          action: 'order.shipped_from_sale',
          entityType: 'order',
          entityId: order.id,
          newValue: { saleId: linkedSale.id, receiptNumber, buyerPhone, buyerPaymentSmsSent },
        })
        .catch(() => {});
    } else {
      // ── Manual-order payment confirmation ───────────────────────────────
      // Non-COD: the customer already paid the seller directly (cash/
      // WhatsApp/mobile money/bank) in FULL — this records that payment as
      // confirmed inside Kentexa and receipts it, exactly like
      // createOfflineIntercityOrder()'s counter flow does, reusing the same
      // recordManualPayment() receipt generator (one numbering scheme, not
      // a second one). The buyer (who paid) is not necessarily the
      // parcel's recipient — e.g. someone paying for a gift shipped to a
      // different person — so this is billed/receipted to buyerName/
      // buyerPhone, falling back to the recipient when the seller didn't
      // distinguish them.
      //
      // COD (isCodSale, declared directly on this form — see
      // directAmountPaid/directBalanceDue above): only what was ACTUALLY
      // paid so far is real. Claiming the full total was "received" here
      // — as this branch used to do unconditionally — would fabricate a
      // payment event and tell the buyer their balance was settled before
      // the Super Agent ever collects it.
      //
      // Fires exactly once, inline in this create call — there is no
      // separate "mark as paid" toggle or GET/view endpoint that could
      // re-trigger it, so a page refresh or reopening this order can never
      // re-send the SMS (the only code path that sends it is this one, run
      // once per successful POST).
      buyerName = dto.buyerName || dto.recipientName;
      buyerPhone = dto.buyerPhone || dto.recipientPhone;

      if (isCodSale) {
        orderAmount = directAmountPaid;
        receiptNumber = null;
        if (directAmountPaid > 0) {
          const invoice = await this.invoicesService.recordManualPayment(order, {
            amount: directAmountPaid,
            paymentMethod: String(dto.paymentMethod ?? 'cash'),
            payerName: buyerName,
            payerPhone: buyerPhone,
          });
          receiptNumber = invoice.receiptNumber;
        }
        try {
          // The one COD text (text 1): goods + boda = total, to pay on delivery.
          buyerPaymentSmsSent = await this.smsService.sendSms(buyerPhone, codText!);
        } catch (e: any) {
          console.warn('Manual order COD confirmation SMS failed:', e?.message);
        }
      } else {
        orderAmount = Number(order.totalAmount || 0);
        const invoice = await this.invoicesService.recordManualPayment(order, {
          amount: orderAmount,
          paymentMethod: String(dto.paymentMethod ?? 'cash'),
          payerName: buyerName,
          payerPhone: buyerPhone,
        });
        receiptNumber = invoice.receiptNumber;

        // SELLER's own brand, never "SUPER AGENT" — no Super Agent is
        // involved yet at this point, the customer is dealing with the
        // seller only. Brand named inline in the sentence rather than as a
        // standalone header line, alongside what was actually bought and
        // the total.
        try {
          buyerPaymentSmsSent = await this.smsService.sendSms(
            buyerPhone,
            `Habari ${buyerName}, ${smsSender} imepokea malipo yako ya TZS ${orderAmount.toLocaleString()} kwa ${dto.description} (${orderRef}).\n\n` +
              `Risiti: ${receiptNumber}\n\n` +
              `Verified by Kentexa`,
          );
        } catch (e: any) {
          console.warn('Manual order payment SMS failed:', e?.message);
        }
      }

      await this.auditLog
        .record({
          actorId: seller.id,
          actorRole: 'seller',
          action: isCodSale ? 'order.manual_cod_confirmed' : 'order.manual_payment_confirmed',
          entityType: 'order',
          entityId: order.id,
          newValue: {
            amount: orderAmount,
            paymentMethod: String(dto.paymentMethod ?? 'cash'),
            receiptNumber,
            buyerPhone,
            buyerPaymentSmsSent,
          },
        })
        .catch(() => {});
    }


    // No SMS here — this used to fire a receiver notification immediately
    // on creation, before the parcel had even been physically handed to
    // transport. The equivalent of "shipment confirmed" for this flow is
    // updateShipmentTransport() (seller/agent uploads transport details and
    // the parcel moves to IN_TRANSIT) — the receiver SMS now fires there
    // instead, matching the same registration/shipment split already
    // applied to createOfflineIntercityOrder()/dispatchParcel().

    return {
      success: true,
      orderId: order.id,
      trackingNumber,
      waybillNumber: storedNumbers?.waybillNumber ?? null,
      customerNumber,
      // Engine booking: what happens next (agent alerted, office collects, drop at office).
      nextAction: parcelResult.nextAction ?? null,
      originCity: dto.originCity,
      destinationCity: dto.destinationCity,
      transitCity,
      expectedArrival: expectedArrivalStr,
      estimatedDays,
      message: 'Agizo limeundwa. Ufuatiliaji umeamilishwa.',
      // Was entirely missing from this response — the success screen had
      // no way to show "this is COD, TZS X still owed" even though the
      // Order itself was already carrying these fields correctly.
      isCod: isCodSale,
      codUpfrontAmount: isCodSale ? codUpfrontAmount : null,
      codRemainingBalance: isCodSale ? codRemainingBalance : null,
      billing: null, // a seller's own sale is free (Ada ya KenteXa, 2026-11-03)
      receipt: {
        receiptNumber,
        amount: orderAmount,
        paymentMethod: String(dto.paymentMethod ?? 'cash'),
        buyerName,
        buyerPhone,
        buyerPaymentSmsSent,
      },
    };
  }

  // ── Create the real Parcel/tracking record for a paid Manual Classified
  // Invoice ──────────────────────────────────────────────────────────────
  // Called from ClassifiedsService.setShippingMethod() once it has created
  // the synthetic Order for a paid invoice. Reuses the same Parcel entity
  // and addTrackingEvent() choke point every other transaction source
  // (seller shipment, online order, standalone Shipment) already funnels
  // through, instead of the raw, orphaned parcel_tracking INSERT this used
  // to do — this is the ONE new public entry point classifieds needed, kept
  // deliberately simple (no route/hub matching, no items array) since the
  // invoice flow doesn't collect that level of detail today.
  // ── Central Parcel-creation for an already-created Order ─────────────────
  // Every flow that produces an Order needing a Kentexa-network shipment
  // leg (createSellerShipment()'s manual-order Order, ClassifiedsService.
  // setShippingMethod()'s paid-invoice Order) calls this AFTER saving its
  // own Order, instead of duplicating destination-hub matching, transit/ETA
  // computation, and the Parcel row's shape inline — replaces the old,
  // much thinner createParcelForClassifiedInvoice() (which never assigned
  // a destination hub at all, making a classified-invoice parcel invisible
  // on every Super Agent's dashboard). Commission math and Order-creation
  // stay 100% owned by each caller — this method never touches Order
  // fields, so a caller's own fee model (real commission vs. the manual-
  // shipment zero-fee rule) is unaffected either way.
  async createParcelForOrder(
    order: Order,
    seller: User,
    buyer: User | null,
    dto: {
      trackingNumber: string;
      source: 'seller_shipment' | 'classified_invoice';
      senderName: string;
      senderPhone: string | null;
      originCity: string;
      destinationCity: string;
      // Seller's explicit hub pick — falls back to a city ILike match when
      // absent (e.g. the classified-invoice flow, which has no hub-picker
      // UI yet).
      destinationSuperAgentId?: number | null;
      transportMethod: string;
      deliveryAddress: string;
      recipientName: string;
      recipientPhone: string;
      description: string;
      weightKg?: number | null;
      parcelSize?: string | null;
      // Value of the GOODS only, excluding shipping — caller's
      // responsibility to compute correctly per its own money model.
      declaredValue: number;
      declaredValueSource: string; // audit metadata, e.g. 'linked_sale' | 'seller_declared' | 'classified_invoice'
      classifiedId?: number | null;
      classifiedInvoiceId?: number | null;
      saleId?: number | null;
      busCompany?: string | null;
      busTicketNumber?: string | null;
      courierName?: string | null;
      courierTrackingRef?: string | null;
      // Wording differs per caller (Kiswahili strings) — kept explicit
      // rather than branched internally on `source`.
      trackingEventNote: string;
      trackingEventActorName: string;
      trackingEventHandlerInfo?: {
        phone?: string;
        location?: string;
        type?: 'super_agent' | 'local_agent' | 'system';
      };
    },
  ): Promise<{
    parcel: Parcel;
    transitCity: string | null;
    expectedArrival: string;
    estimatedDays: number;
  }> {
    // Defense in depth — same idempotent find-then-reuse pattern
    // superAgentReceiveOrder() already uses; the DB's own unique
    // constraint on trackingNumber is the real backstop.
    const existing = await this.parcelRepo.findOne({
      where: { trackingNumber: dto.trackingNumber },
    });
    if (existing) {
      return {
        parcel: existing,
        transitCity: (existing as any).transitCity ?? null,
        expectedArrival: (existing as any).expectedArrival ?? '',
        estimatedDays: 0,
      };
    }

    const isSameCity =
      dto.originCity.toLowerCase() === dto.destinationCity.toLowerCase();

    let transitCity: string | null = null;
    let estimatedDays = 1;
    let expectedArrivalStr: string;

    if (isSameCity) {
      estimatedDays = 1;
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      expectedArrivalStr = tomorrow.toISOString().split('T')[0];
    } else {
      const route = await this.routeRepo
        .findOne({
          where: {
            originCity: dto.originCity,
            destinationCity: dto.destinationCity,
            isActive: true,
          },
        })
        .catch(() => null);
      transitCity = (route as any)?.transitCity || null;
      estimatedDays = route?.estimatedDays || 2;
      const arrival = new Date();
      arrival.setDate(arrival.getDate() + estimatedDays);
      expectedArrivalStr = arrival.toISOString().split('T')[0];
    }

    // The seller's explicit pick wins when given (validated: must be a
    // real, active hub) — falls back to the auto-match-by-city otherwise.
    const destAgent =
      dto.transportMethod === 'super_agent'
        ? dto.destinationSuperAgentId
          ? await this.superAgentRepo
              .findOne({
                // A seller's order never goes to a training office.
                where: {
                  id: dto.destinationSuperAgentId,
                  status: 'active' as any,
                  isTrainingOffice: false,
                },
              })
              .catch(() => null)
          : await this.superAgentRepo
              .findOne({
                where: { city: ILike(dto.destinationCity), status: 'active' as any, isTrainingOffice: false },
              })
              .catch(() => null)
        : null;

    const parcel = (await this.parcelRepo.save(
      this.parcelRepo.create({
        trackingNumber: dto.trackingNumber,
        source: dto.source,
        order,
        seller,
        buyer: buyer || null,
        senderName: dto.senderName,
        senderPhone: dto.senderPhone,
        destinationSuperAgent: destAgent || null,
        originCity: dto.originCity || 'Tanzania',
        destinationCity: dto.destinationCity || 'Tanzania',
        transitCity,
        expectedArrival: expectedArrivalStr,
        deliveryAddress: dto.deliveryAddress,
        recipientName: dto.recipientName,
        buyerPhone: dto.recipientPhone,
        description: dto.description,
        weightKg: dto.weightKg ?? null,
        parcelSize: dto.parcelSize || 'small',
        declaredValue: dto.declaredValue,
        declaredValueCurrency: 'TZS',
        classifiedId: dto.classifiedId ?? null,
        classifiedInvoiceId: dto.classifiedInvoiceId ?? null,
        saleId: dto.saleId ?? null,
        transportMethod: dto.transportMethod,
        busCompany: dto.busCompany || null,
        busTicketNumber: dto.busTicketNumber || null,
        courierName: dto.courierName || null,
        courierTrackingRef: dto.courierTrackingRef || null,
        platformFeePaid: false,
        status: ParcelStatus.PENDING,
      } as any) as any,
    )) as unknown as Parcel;

    await this.addTrackingEvent(
      parcel,
      ParcelStatus.PENDING,
      dto.originCity,
      dto.trackingEventNote,
      dto.trackingEventActorName,
      dto.trackingEventHandlerInfo ?? { type: 'system' },
    );

    // Gate 3: a seller's parcel uses the same logistics lifecycle and keeps
    // its commerce context -- its Shipment points back at the Order.
    await this.dataSource
      .transaction((manager) => linkIntakeShipment(manager, {
        parcelId: parcel.id,
        channel: dto.source === 'seller_shipment' ? 'seller_shipment' : 'order',
        actorUserId: seller.id,
      }))
      .catch((error) => console.warn('Seller Shipment link failed:', error?.message));

    await this.auditLog
      .record({
        actorId: seller.id,
        actorRole: 'seller',
        action: 'parcel.declared_value_set',
        entityType: 'parcel',
        entityId: parcel.id,
        newValue: {
          declaredValue: dto.declaredValue,
          currency: 'TZS',
          source: dto.declaredValueSource,
        },
      })
      .catch(() => {});

    return { parcel, transitCity, expectedArrival: expectedArrivalStr, estimatedDays };
  }

  // ── Seller or agent uploads transport details after pickup ───────────────

  async updateShipmentTransport(
    user: User,
    trackingNumber: string,
    dto: {
      busCompany?: string;
      busTicketNumber?: string;
      busDeparture?: string;
      courierName?: string;
      courierTrackingRef?: string;
      notes?: string;
    },
  ) {
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: { order: true, seller: true, destinationSuperAgent: true },
    });
    if (!parcel) throw new NotFoundException('Parcel not found');

    // Prevent duplicate — if already in transit, reject
    if (
      (parcel as any).status === ParcelStatus.IN_TRANSIT ||
      (parcel as any).status === ParcelStatus.DELIVERED ||
      (parcel as any).status === ParcelStatus.DISPATCHED
    ) {
      throw new BadRequestException(
        `Maelezo ya usafiri yameshawekwa. Kifurushi kiko ${(parcel as any).status}.`,
      );
    }

    // Update parcel with transport details and mark in transit
    await this.parcelRepo.update((parcel as any).id, {
      busCompany: dto.busCompany || (parcel as any).busCompany,
      busTicketNumber: dto.busTicketNumber || (parcel as any).busTicketNumber,
      busDeparture: dto.busDeparture || null,
      courierName: dto.courierName || (parcel as any).courierName,
      courierTrackingRef:
        dto.courierTrackingRef || (parcel as any).courierTrackingRef,
      status: ParcelStatus.IN_TRANSIT,
      dispatchTime: new Date(),
    });

    // Also update the linked order status so seller dashboard reflects change
    if (parcel.order?.id) {
      await this.orderRepo.update(parcel.order.id, {
        status: OrderStatus.IN_TRANSIT,
      });
    }

    await this.addTrackingEvent(
      parcel,
      ParcelStatus.IN_TRANSIT,
      (parcel as any).originCity || '',
      `Imetumwa via ${dto.busCompany || dto.courierName || 'usafiri'}` +
        (dto.busTicketNumber ? ` — Tiketi: ${dto.busTicketNumber}` : '') +
        (dto.courierTrackingRef ? ` — Ref: ${dto.courierTrackingRef}` : ''),
      user.name || 'Muuzaji',
      {
        phone: user.phone || undefined,
        location: (parcel as any).originCity || undefined,
        type: 'system',
      },
    );

    // Shipment-confirmed SMS to the receiver — now, at actual handoff to
    // transport, never at creation. Branded as the seller's own store (this
    // flow is the seller's own shipment, not necessarily handled by a
    // registered Super Agent), falling back to the destination hub's name
    // if one was assigned and the seller has no store branding set.
    let receiverSmsSent = false;
    if ((parcel as any).buyerPhone) {
      // senderName was resolved at creation time to whichever profile
      // (personal or business) was active when the shipment was sent —
      // prefer it over storeName/seller.name, which always reflect the
      // account's raw identity regardless of what was actually posted as.
      const brand =
        (parcel as any).senderName ||
        (parcel.seller as any)?.storeName ||
        parcel.seller?.name ||
        (parcel as any).destinationSuperAgent?.businessName ||
        'KenteXa Network';
      const transportLine = dto.busCompany
        ? `Usafiri: ${dto.busCompany}`
        : dto.courierName
          ? `Usafiri: ${dto.courierName}`
          : null;
      const referenceLine =
        dto.busTicketNumber || dto.courierTrackingRef
          ? `Rejea: ${dto.busTicketNumber || dto.courierTrackingRef}`
          : null;
      const departureLine = dto.busDeparture ? `Kuondoka: ${dto.busDeparture}` : null;
      try {
        receiverSmsSent = await this.smsService.sendSms(
          (parcel as any).buyerPhone,
          `${smsSafeName(brand)}\n\n` +
            `Habari ${(parcel as any).recipientName || ''}, kifurushi kutoka kwa ${smsSafeName((parcel as any).senderName || parcel.seller?.name)} kimeshatumwa.\n\n` +
            `Kifurushi: ${customerParcelNumber(parcel)}\n` +
            [
              transportLine,
              departureLine,
              `Njia: ${(parcel as any).originCity} - ${(parcel as any).destinationCity}`,
              referenceLine,
            ]
              .filter(Boolean)
              .join('\n') +
            `\n\nFuatilia: ${FRONTEND_URL}/?track=${customerTrackRef(parcel)}\n\n` +
            `Verified by Kentexa`,
        );
      } catch (e: any) {
        console.warn('Seller-shipment receiver SMS failed:', e?.message);
      }
    }

    await this.auditLog
      .record({
        actorId: user.id,
        actorRole: 'seller',
        action: 'parcel.shipment_confirmed',
        entityType: 'parcel',
        entityId: (parcel as any).id,
        newValue: {
          busCompany: dto.busCompany || null,
          courierName: dto.courierName || null,
          receiverPhone: (parcel as any).buyerPhone,
          receiverSmsSent,
        },
      })
      .catch(() => {});

    return { message: 'Maelezo ya usafiri yamehifadhiwa', trackingNumber, receiverSmsSent };
  }

  // ── Seller or Super Agent confirms arrival at destination ────────────────

  async confirmShipmentArrived(
    user: User,
    trackingNumber: string,
    dto: {
      city?: string;
      note?: string;
    },
    roleContext?: RoleContext,
  ) {
    const parcel = await this.parcelRepo.findOne({
      where: { trackingNumber },
      relations: { destinationSuperAgent: true, superAgent: true, order: true },
    });
    if (!parcel) throw new NotFoundException('Parcel not found');

    if (!roleContext || roleContext.roleType !== AccountRoleType.SUPER_AGENT ||
        roleContext.userId !== user.id) {
      throw new ForbiddenException('A receiving Super Agent must confirm physical arrival');
    }
    const callingAgent = await this.superAgentRepo.findOne({ where: {
      id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE,
    } });
    if (!callingAgent || (callingAgent.workspaceId != null &&
        callingAgent.workspaceId !== roleContext.workspaceId)) {
      throw new ForbiddenException('An active receiving hub is required');
    }
    const arrivalCity = callingAgent.city;
    await this.recordDestinationHubReceipt(
      parcel, callingAgent, user, roleContext, ParcelStatus.AWAITING_BUYER,
      dto.note || `Imefika ${arrivalCity}. Inasubiri uamuzi wa mpokeaji.`,
    );
    // The transaction binds an unassigned destination to the real receiver.
    (parcel as any).destinationSuperAgent = callingAgent;

    await this.addTrackingEvent(
      parcel,
      ParcelStatus.AWAITING_BUYER,
      arrivalCity,
      dto.note || `Imefika ${arrivalCity}. Inasubiri uamuzi wa mpokeaji.`,
      user.name || 'Muuzaji',
      {
        phone: user.phone || undefined,
        location: arrivalCity || undefined,
        type: 'super_agent',
      },
      true,
    );

    const recipientName = (parcel as any).recipientName || 'Mpokeaji';
    const arrivalHub =
      (parcel as any).destinationSuperAgent || (parcel as any).superAgent || null;
    const arrivalBrand = smsSafeName(arrivalHub?.businessName) || 'KenteXa Network';
    const arrivalAddressLine = arrivalHub?.address
      ? `Mahali: ${arrivalHub.address}`
      : null;
    const arrivalPhoneLine = arrivalHub?.phone
      ? `Simu ya ofisi: ${arrivalHub.phone}`
      : null;

    // SMS 2: Buyer action required (essential)
    if ((parcel as any).buyerPhone) {
      await this.smsService
        .sendSms(
          (parcel as any).buyerPhone,
          withOfficePhone(`${arrivalBrand}\n\n` +
            `Habari ${recipientName}! Bidhaa yako (${customerParcelNumber(parcel)}) ` +
            `imefika ${arrivalCity}. Ingia KenteXa kuchagua: uchukue mwenyewe au omba delivery.\n\n` +
            [arrivalAddressLine, arrivalPhoneLine].filter(Boolean).join('\n') +
            (arrivalAddressLine || arrivalPhoneLine ? '\n\n' : '') +
            `Fuatilia: ${FRONTEND_URL}/?track=${customerTrackRef(parcel)}\n\n` +
            `Verified by Kentexa`, arrivalHub),
        )
        .catch(() => {});
    }

    // Agents see this new job in their dashboard on next refresh by querying
    // available jobs directly — no broadcast/SMS needed here (cost saving).

    return {
      message: 'Umesajili kuwasili. SMS imetumwa kwa mpokeaji.',
      trackingNumber,
    };
  }

  // ── Buyer requests last-mile delivery ────────────────────────────────────

  private assertParcelRecipient(parcel: Parcel, buyer: User): void {
    // Profile updates canonicalize Tanzanian numbers to +255, while older
    // counter receipts retain the locally entered 0-prefix. Accept those
    // two representations of the same number without a suffix-only match.
    const normalize = (value?: string | null) => {
      const digits = (value || '').replace(/[\s()-]/g, '');
      if (/^0[67]\d{8}$/.test(digits)) return `+255${digits.slice(1)}`;
      if (/^255[67]\d{8}$/.test(digits)) return `+${digits}`;
      return digits;
    };
    const samePhone = !!buyer.phone && !!parcel.buyerPhone &&
      normalize(parcel.buyerPhone) === normalize(buyer.phone);
    if (!samePhone && parcel.order?.buyer?.id !== buyer.id) {
      throw new ForbiddenException('Only the parcel recipient can choose delivery');
    }
  }

  // Choosing a method does not prove physical possession. Serialize both
  // choices on the parcel and require the receiving hub's earlier receipt.
  private async chooseDestinationMethod(
    buyer: User, trackingNumber: string,
    agentId?: number, address?: string,
  ): Promise<{ agent: Agent | null; fee: number | null }> {
    return this.dataSource.transaction(async manager => {
      const lookup = await manager.getRepository(Parcel).findOne({ where: { trackingNumber } });
      if (!lookup) throw new NotFoundException('Parcel not found');
      await manager.query('SELECT id FROM public.parcel WHERE id=$1 FOR UPDATE', [lookup.id]);
      const parcel = await manager.getRepository(Parcel).findOne({
        where: { id: lookup.id },
        relations: { order: { buyer: true }, destinationSuperAgent: true },
      });
      if (!parcel) throw new NotFoundException('Parcel not found');
      this.assertParcelRecipient(parcel, buyer);
      if (![ParcelStatus.ARRIVED_AT_HUB, ParcelStatus.AWAITING_BUYER].includes(parcel.status) ||
          parcel.buyerRequestedDelivery != null) {
        throw new ConflictException('Delivery method has already been selected or parcel is unavailable');
      }
      const receipt = await manager.getRepository(ParcelCustodyEvent).findOne({
        where: { parcelId: parcel.id, eventKind: 'destination_hub_received' },
      });
      if (!receipt || receipt.toCustodianType !== 'super_agent' ||
          receipt.toCustodianId !== parcel.destinationSuperAgent?.id) {
        throw new ConflictException('Receiving hub must confirm possession first');
      }
      let agent: Agent | null = null;
      let fee: number | null = null;
      if (agentId !== undefined) {
        agent = await manager.getRepository(Agent).findOne({
          where: { id: agentId, status: AgentStatus.APPROVED }, relations: { user: true },
        });
        if (!agent?.user?.id || ![agent.city, agent.district, agent.region].some(
          city => city?.trim().toLowerCase() === parcel.destinationCity.trim().toLowerCase(),
        )) throw new BadRequestException('Selected agent cannot deliver to this destination');
        fee = Number(agent.deliveryCommission);
        if (!Number.isFinite(fee) || fee < 0) throw new ConflictException('Agent delivery fee is unavailable');
      }
      await manager.getRepository(Parcel).update(parcel.id, {
        buyerRequestedDelivery: !!agent,
        ...(agent ? {
          localAgentId: String(agent.user.id), localAgentName: agent.fullName,
          agreedDeliveryFee: fee, deliveryAddress: address?.trim() || parcel.deliveryAddress,
        } : {
          // A historical open claim was only an assignment, never custody.
          // It cannot survive the recipient's decision to collect at the hub.
          localAgentId: null, localAgentName: null, claimedAt: null,
        }),
      });
      await manager.getRepository(ParcelTracking).insert({
        parcel, status: parcel.status, city: parcel.destinationCity,
        note: agent ? `Recipient requested delivery by ${agent.fullName}` : 'Recipient plans to collect at the hub',
        updatedBy: buyer.name || 'Recipient', handlerType: 'system',
      });
      return { agent, fee };
    });
  }

  async buyerRequestDelivery(
    buyer: User,
    trackingNumber: string,
    dto: {
      agentId: number;
      agreedFee?: number; // legacy clients; server uses the agent's current fee
      address?: string;
    },
  ) {
    if (!Number.isInteger(dto.agentId) || dto.agentId <= 0) {
      throw new BadRequestException('Select a registered delivery agent');
    }
    const { agent, fee } = await this.chooseDestinationMethod(buyer, trackingNumber, dto.agentId, dto.address);

    // SMS 3: Chosen agent gets notified (essential)
    if (agent!.user?.phone) {
      const [numbers] = await this.dataSource.query(
        `SELECT "trackingNumber", "waybillNumber", "createdAt" FROM public.parcel WHERE "trackingNumber" = $1 LIMIT 1`,
        [trackingNumber],
      );
      await this.smsService
        .sendSms(
          agent!.user.phone,
          `KenteXa: Habari ${agent!.fullName}! Mpokeaji amekuomba ufanye delivery ya ` +
            `kifurushi ${numbers ? customerParcelNumber(numbers) : trackingNumber} kwa TZS ${fee!.toLocaleString()}. ` +
            `Ingia dashibodini kupokea maelezo. ${FRONTEND_URL}`,
        )
        .catch(() => {});
    }

    return { message: 'Ombi la delivery limetumwa kwa wakala', trackingNumber, agreedFee: fee };
  }

  // ── Buyer chooses self-pickup ─────────────────────────────────────────────

  async buyerSelfPickup(buyer: User, trackingNumber: string) {
    await this.chooseDestinationMethod(buyer, trackingNumber);

    return {
      message: 'Umechagua kuchukua mwenyewe; kifurushi kinasubiri kukabidhiwa kwenye hub.',
      trackingNumber,
    };
  }

  private async receivingPickupHub(user: User, roleContext: RoleContext): Promise<SuperAgent> {
    if (!roleContext || roleContext.roleType !== AccountRoleType.SUPER_AGENT ||
        roleContext.userId !== user.id) {
      throw new ForbiddenException('Only the receiving Super Agent can confirm pickup');
    }
    const hub = await this.superAgentRepo.findOne({ where: {
      id: roleContext.profileId, userId: user.id, status: SuperAgentStatus.ACTIVE,
    } });
    if (!hub || (hub.workspaceId != null && hub.workspaceId !== roleContext.workspaceId)) {
      throw new ForbiddenException('An active receiving hub is required');
    }
    return hub;
  }

  private async assertPickupPayment(parcel: Parcel, allowCod = false): Promise<void> {
    if (parcel.order && ![OrderStatus.READY_PICKUP, OrderStatus.IN_TRANSIT, OrderStatus.DELIVERED].includes(parcel.order.status)) {
      throw new ConflictException('Order is not eligible for recipient handover');
    }
    if (parcel.order?.escrowStatus === 'refunded') {
      throw new ConflictException('Refunded order cannot be handed over');
    }
    if (parcel.order?.paymentMethod === OrderPaymentMethod.COD && !allowCod) {
      throw new ConflictException('COD pickup requires a separate verified collection path');
    }
    if (parcel.order) {
      const evidence = await this.paymentEvidence.check({
        id: parcel.order.id, source: parcel.order.source,
        paymentMethod: parcel.order.paymentMethod,
        totalAmount: parcel.order.totalAmount,
        codUpfrontAmount: parcel.order.codUpfrontAmount,
        paymentMode: (parcel.order as any).paymentMode,
      });
      if (evidence.applicable && !evidence.sufficient) {
        throw new ConflictException('Order payment evidence is insufficient');
      }
    }
  }

  // L6: for new Journey-backed parcels, the terminal leg is authority over
  // the final physical handoff. Legacy/direct-transport Journeys without a
  // terminal leg preserve the existing recipient choice flow.
  private async assertJourneyTerminalAuthority(
    manager: any,
    parcel: Parcel,
    mode: 'customer_pickup' | 'last_mile',
    agentUserId?: number,
  ): Promise<void> {
    if (!parcel.journeySelectionId) return;
    const selection = await manager.getRepository(JourneySelection).findOne({ where: { id: parcel.journeySelectionId } });
    if (!selection || selection.status !== JourneySelectionStatus.COMMITTED) {
      throw new ConflictException('Committed Journey authority is required for final handoff');
    }
    const legs = await manager.getRepository(JourneyLeg).find({
      where: { journeySelectionId: selection.id }, order: { sequence: 'ASC' },
    });
    const terminal = [...legs].reverse().find((leg: JourneyLeg) =>
      leg.type === JourneyLegType.LAST_MILE || leg.type === JourneyLegType.CUSTOMER_PICKUP);
    if (!terminal) return;
    if (mode === 'customer_pickup' && terminal.type !== JourneyLegType.CUSTOMER_PICKUP) {
      throw new ConflictException('Selected Journey requires last-mile delivery');
    }
    if (mode === 'last_mile' && terminal.type !== JourneyLegType.LAST_MILE) {
      throw new ConflictException('Selected Journey requires customer pickup');
    }
    if (mode === 'last_mile' && terminal.agentId != null && terminal.agentId !== agentUserId) {
      throw new ForbiddenException('Selected Journey assigns a different last-mile Agent');
    }
  }

  private async lockedPickupParcel(manager: any, snapshot: Parcel, trackingNumber: string, hub: SuperAgent, allowCod = false): Promise<Parcel> {
    if (snapshot.order?.id) {
      await manager.query('SELECT id FROM public."order" WHERE id=$1 FOR UPDATE', [snapshot.order.id]);
    }
    await manager.query('SELECT id FROM public.parcel WHERE id=$1 FOR UPDATE', [snapshot.id]);
    const parcel: Parcel | null = await manager.getRepository(Parcel).findOne({
      where: { id: snapshot.id },
      relations: { order: { buyer: true }, shipment: true, destinationSuperAgent: true },
    });
    if (!parcel || parcel.order?.id !== snapshot.order?.id || parcel.trackingNumber !== trackingNumber ||
        ![ParcelStatus.ARRIVED_AT_HUB, ParcelStatus.AWAITING_BUYER].includes(parcel.status) ||
        parcel.buyerRequestedDelivery === true || parcel.localAgentId != null) {
      throw new ConflictException('Parcel is not awaiting recipient pickup');
    }
    if (parcel.destinationSuperAgent?.id !== hub.id) {
      throw new ForbiddenException('Only the receiving hub can hand over this parcel');
    }
    if (parcel.shipment?.status === ShipmentStatus.CANCELLED) {
      throw new ConflictException('Cancelled shipment cannot be handed over');
    }
    const latest = await manager.getRepository(ParcelCustodyEvent).findOne({
      where: { parcelId: parcel.id }, order: { recordedAt: 'DESC', id: 'DESC' },
    });
    if (!latest || latest.eventKind !== 'destination_hub_received' ||
        latest.toCustodianType !== 'super_agent' || latest.toCustodianId !== hub.id) {
      throw new ConflictException('Receiving hub custody is not verified');
    }
    const [challenge] = await manager.query(`SELECT "pickupCodeHash", "pickupCodeExpiresAt",
      "pickupCodeIssuedAt", "pickupCodeAttempts" FROM public.parcel WHERE id=$1`, [parcel.id]);
    if (!challenge) throw new ConflictException('Parcel challenge state is unavailable');
    Object.assign(parcel, challenge);
    await this.assertPickupPayment(parcel, allowCod);
    return parcel;
  }

  // A recipient with or without an account receives a short-lived code on
  // the parcel's contact phone. The code is never returned to hub staff.
  async issueRecipientPickupCode(user: User, trackingNumber: string, roleContext: RoleContext) {
    const hub = await this.receivingPickupHub(user, roleContext);
    const snapshot = await this.parcelRepo.findOne({ where: { trackingNumber }, relations: { order: true } });
    if (!snapshot) throw new NotFoundException('Parcel not found');
    const code = String(randomInt(100000, 1000000));
    const salt = randomBytes(16).toString('hex');
    // Bind the challenge to the recipient contact, so an address/phone edit
    // cannot silently redirect an already issued handover credential.
    const snapshotPhone = snapshot.buyerPhone;
    if (!snapshotPhone) throw new ConflictException('Recipient contact number is missing');
    const hash = `${salt}:${scryptSync(`${code}:${snapshotPhone}`, salt, 32).toString('hex')}`;
    const now = new Date();
    const phone = await this.dataSource.transaction(async manager => {
      const parcel = await this.lockedPickupParcel(manager, snapshot, trackingNumber, hub, true);
      if (!parcel.buyerPhone) throw new ConflictException('Recipient contact number is missing');
      if (parcel.buyerPhone !== snapshotPhone) throw new ConflictException('Recipient contact changed; retry');
      if (parcel.pickupCodeIssuedAt && now.getTime() - new Date(parcel.pickupCodeIssuedAt).getTime() < 60_000) {
        throw new ConflictException('Wait before sending another pickup code');
      }
      await manager.getRepository(Parcel).update(parcel.id, {
        pickupCodeHash: hash, pickupCodeIssuedAt: now,
        pickupCodeExpiresAt: new Date(now.getTime() + 10 * 60_000), pickupCodeAttempts: 0,
      });
      return parcel.buyerPhone;
    });
    const sent = await this.smsService.sendSms(phone!,
      withOfficePhone(`KenteXa: Code ya kuchukua kifurushi ${customerParcelNumber(snapshot)} ni ${code}. Inaisha ndani ya dakika 10. Mpe mhudumu wa hub tu unapochukua kifurushi.`, hub), true);
    if (!sent) {
      await this.parcelRepo.createQueryBuilder().update(Parcel)
        .set({ pickupCodeHash: null, pickupCodeExpiresAt: null, pickupCodeIssuedAt: null })
        .where('id = :id AND "pickupCodeHash" = :hash', { id: snapshot.id, hash }).execute();
      throw new ConflictException('Pickup code could not be sent; retry');
    }
    return { message: 'Pickup code sent to recipient', trackingNumber };
  }

  // The receiving hub sees the recipient's code at the physical handover.
  // Financial order completion remains with the canonical order services.
  private async writePickupHandoverIn(
    manager: any, parcel: Parcel, hub: SuperAgent, user: User, roleContext: RoleContext,
    cash?: { agentShare: number; liability: number },
  ): Promise<void> {
    await manager.getRepository(ParcelCustodyEvent).insert({
      parcelId: parcel.id, eventKind: 'recipient_self_pickup',
      operationKey: `recipient-self-pickup:${hub.id}`,
      fromCustodianType: 'super_agent', fromCustodianId: hub.id,
      toCustodianType: 'recipient_contact', toCustodianId: null,
      actorSource: 'account_role', actorUserId: user.id,
      actorAccountRoleId: roleContext.accountRoleId, actorRoleType: roleContext.roleType,
      actorWorkspaceId: roleContext.workspaceId ?? null,
      actorProviderId: null, hubId: hub.id, assignmentId: null,
      evidenceRef: `sms-challenge:${createHash('sha256').update(parcel.pickupCodeHash!).digest('hex')}`,
    });
    await manager.getRepository(Parcel).update(parcel.id, {
      status: ParcelStatus.SELF_PICKUP, deliveredTime: new Date(),
      buyerRequestedDelivery: false,
      pickupCodeHash: null, pickupCodeExpiresAt: null, pickupCodeAttempts: 0,
    });
    if (parcel.order?.id && parcel.order.status !== OrderStatus.DELIVERED) {
      await manager.getRepository(Order).update(parcel.order.id, {
        status: OrderStatus.DELIVERED, deliveredAt: new Date(),
      });
    }
    if (parcel.order?.id) await settleOrderOnDelivery(manager, parcel.order.id);
    // Gate 3: derived from the custody event and Parcel status just written.
    if (parcel.shipment?.id) await projectShipment(manager, parcel.shipment.id);
    if (cash?.agentShare) {
      await manager.getRepository(Parcel).increment({ id: parcel.id }, 'superAgentEarnings', cash.agentShare);
    }
    if (cash?.liability) {
      await manager.getRepository(SuperAgent).increment({ id: hub.id }, 'codCashHeld', cash.liability);
    }
    await manager.getRepository(ParcelTracking).insert({
      parcel, status: ParcelStatus.SELF_PICKUP, city: hub.city,
      note: 'Receiving hub confirmed parcel handed to recipient',
      updatedBy: hub.businessName, handlerType: 'super_agent',
      handlerPhone: hub.phone || user.phone || null,
      handlerLocation: hub.address || hub.city,
    });
  }

  private pickupCodeMatches(parcel: Parcel, code: string): boolean {
    if (!parcel.pickupCodeHash || !parcel.pickupCodeExpiresAt ||
        new Date(parcel.pickupCodeExpiresAt).getTime() <= Date.now() || parcel.pickupCodeAttempts >= 5) {
      throw new ConflictException('Pickup code has expired or is unavailable');
    }
    const [salt, expected] = parcel.pickupCodeHash.split(':');
    if (!salt || !expected || expected.length !== 64) return false;
    return timingSafeEqual(Buffer.from(expected, 'hex'),
      scryptSync(`${code}:${parcel.buyerPhone || ''}`, salt, 32));
  }

  async confirmRecipientPickup(user: User, trackingNumber: string, code: string, roleContext: RoleContext) {
    if (!/^\d{6}$/.test(code || '')) throw new BadRequestException('Enter the six-digit pickup code');
    const hub = await this.receivingPickupHub(user, roleContext);
    const snapshot = await this.parcelRepo.findOne({ where: { trackingNumber }, relations: { order: true } });
    if (!snapshot) throw new NotFoundException('Parcel not found');
    const outcome = await this.dataSource.transaction(async manager => {
      const parcel = await this.lockedPickupParcel(manager, snapshot, trackingNumber, hub);
      if (!this.pickupCodeMatches(parcel, code)) {
        await manager.getRepository(Parcel).update(parcel.id, { pickupCodeAttempts: parcel.pickupCodeAttempts + 1 });
        return { invalid: true };
      }
      await this.writePickupHandoverIn(manager, parcel, hub, user, roleContext);
      return { invalid: false };
    });
    if (outcome.invalid) throw new BadRequestException('Incorrect pickup code');
    return { message: 'Recipient pickup confirmed by receiving hub', trackingNumber };
  }

  /** COD cash and physical custody must commit with the canonical seller release. */
  async confirmCodRecipientPickup(
    user: User, trackingNumber: string, code: string, collectedAmount: number, roleContext: RoleContext,
  ) {
    if (!/^\d{6}$/.test(code || '')) throw new BadRequestException('Enter the six-digit pickup code');
    if (!Number.isFinite(collectedAmount) || collectedAmount < 0) {
      throw new BadRequestException('Enter the COD balance actually collected');
    }
    const hub = await this.receivingPickupHub(user, roleContext);
    const snapshot = await this.parcelRepo.findOne({ where: { trackingNumber }, relations: { order: true } });
    if (!snapshot?.order || snapshot.order.paymentMethod !== OrderPaymentMethod.COD) {
      throw new ConflictException('This parcel does not have a COD order');
    }

    // A separate short transaction records bad attempts durably. The release
    // transaction revalidates the code and state under locks before any credit.
    const preflight = await this.dataSource.transaction(async manager => {
      const parcel = await this.lockedPickupParcel(manager, snapshot, trackingNumber, hub, true);
      if (!parcel.order || parcel.order.paymentMethod !== OrderPaymentMethod.COD ||
          parcel.order.codBalanceCollected || parcel.order.escrowStatus === 'released') {
        throw new ConflictException('COD balance is already settled or unavailable');
      }
      if (!this.pickupCodeMatches(parcel, code)) {
        await manager.getRepository(Parcel).update(parcel.id, { pickupCodeAttempts: parcel.pickupCodeAttempts + 1 });
        return { invalid: true as const };
      }
      const expected = Number(parcel.order.codRemainingBalance || 0);
      if (!Number.isFinite(expected) || Math.round(expected * 100) !== Math.round(collectedAmount * 100)) {
        throw new ConflictException(`Expected COD balance is TZS ${expected.toLocaleString()}`);
      }
      return { invalid: false as const, order: parcel.order, expected };
    });
    if (preflight.invalid) throw new BadRequestException('Incorrect pickup code');
    const { order, expected } = preflight;
    const handlingFee = Math.round(expected * COD_HANDLING_FEE_PERCENT) / 100;
    const kentexaShare = Math.round(handlingFee * COD_HANDLING_FEE_KENTEXA_SHARE_PERCENT) / 100;
    const agentShare = Math.round((handlingFee - kentexaShare) * 100) / 100;
    const manual = order.source === OrderSource.SELLER_SHIPMENT;
    const sellerNet = Math.round((Number(order.sellerAmount || 0) - handlingFee) * 100) / 100;
    if (!manual && sellerNet < 0) throw new ConflictException('COD proceeds cannot cover the handling fee');
    const now = new Date();
    const companion = {
      codBalanceCollected: true, codBalanceCollectedByAgentId: hub.id,
      codBalanceCollectedAt: now, paymentStatus: OrderPaymentStatus.PAID,
      status: OrderStatus.DELIVERED, deliveredAt: now,
    };
    const complete = async (manager: any) => {
      const parcel = await this.lockedPickupParcel(manager, snapshot, trackingNumber, hub, true);
      if (!parcel.order || parcel.order.id !== order.id ||
          parcel.order.source !== order.source ||
          parcel.order.paymentMethod !== order.paymentMethod ||
          parcel.order.seller?.id !== order.seller?.id ||
          parcel.order.workspaceId !== order.workspaceId ||
          Number(parcel.order.totalAmount || 0) !== Number(order.totalAmount || 0) ||
          (parcel.order.codUpfrontAmount !== order.codUpfrontAmount &&
            Number(parcel.order.codUpfrontAmount) !== Number(order.codUpfrontAmount)) ||
          Number(parcel.order.codRemainingBalance || 0) !== expected ||
          Number(parcel.order.sellerAmount || 0) !== Number(order.sellerAmount || 0) ||
          !this.pickupCodeMatches(parcel, code)) {
        throw new ConflictException('COD handover changed; request a new code');
      }
      await this.writePickupHandoverIn(manager, parcel, hub, user, roleContext, {
        agentShare, liability: manual ? kentexaShare : expected,
      });
      await this.invoicesService.recordCodBalanceCollected(order, Number(order.totalAmount || 0), manager);
    };

    if (manual) {
      // Seller-arranged shipments have no Kentexa-held seller proceeds.
      await this.dataSource.transaction(async manager => {
        await manager.query('SELECT id FROM public."order" WHERE id=$1 FOR UPDATE', [order.id]);
        const [row] = await manager.query('SELECT "codBalanceCollected" FROM public."order" WHERE id=$1', [order.id]);
        if (row?.codBalanceCollected) throw new ConflictException('COD balance already collected');
        await complete(manager);
        await manager.getRepository(Order).update(order.id, companion);
        // The seller's own sale is paid and handed over: completed, not left delivered.
        await settleOrderOnDelivery(manager, order.id, now);
      });
    } else {
      await this.orderRelease.releaseSellerProceeds({
        orderId: order.id, source: 'COD_DELIVERY', amount: sellerNet,
        orderUpdate: companion, completeInTransaction: complete,
      });
    }
    return { message: 'COD recipient pickup confirmed by receiving hub', trackingNumber };
  }

  // ── Get seller's shipments ────────────────────────────────────────────────

  async getMyShipments(seller: User) {
    return this.parcelRepo.find({
      where: { seller: { id: seller.id }, source: 'seller_shipment' },
      relations: { order: true },
      order: { createdAt: 'DESC' } as any,
    });
  }

  // ── Get buyer's incoming parcels by phone ─────────────────────────────────

  async getBuyerParcels(phone: string) {
    const parcels = await this.parcelRepo.find({
      where: { buyerPhone: phone },
      order: { createdAt: 'DESC' } as any,
      take: 20,
    });
    return parcels.map((p) => ({
      trackingNumber: p.trackingNumber,
      status: p.status,
      originCity: (p as any).originCity,
      destinationCity: (p as any).destinationCity,
      description: (p as any).description,
      senderName: (p as any).senderName,
      expectedArrival: (p as any).expectedArrival,
      buyerRequestedDelivery: (p as any).buyerRequestedDelivery,
    }));
  }

  private statusLabel(status: ParcelStatus, city: string): string {
    const labels: Partial<Record<ParcelStatus, string>> = {
      [ParcelStatus.COLLECTION_REQUESTED]: 'Ombi la kukusanya limewasilishwa',
      [ParcelStatus.COLLECTED_BY_AGENT]: 'Imekusanywa na wakala',
      [ParcelStatus.RECEIVED_AT_HUB]: `Imepokewa kwenye hub — ${city}`,
      [ParcelStatus.VERIFIED]: 'Imethibitishwa',
      [ParcelStatus.READY_FOR_DISPATCH]: 'Iko tayari kutumwa',
      [ParcelStatus.DISPATCHED]: `Imetumwa kutoka ${city}`,
      [ParcelStatus.IN_TRANSIT]: 'Ipo njiani',
      [ParcelStatus.ARRIVED_AT_HUB]: `Imefika ${city}`,
    };
    return labels[status] || status?.replace(/_/g, ' ') || 'Unknown';
  }
  // ── Admin: Hub Management ─────────────────────────────────────────────────

  async adminGetAllSuperAgents(status?: string): Promise<SuperAgent[]> {
    const where: any = status ? { status } : {};
    return this.superAgentRepo.find({
      where,
      relations: { user: true },
      order: { createdAt: 'DESC' },
    });
  }

  async adminAssignHub(
    superAgentId: number,
    dto: {
      hubCity: string;
      hubName: string;
      hubAddress?: string;
      coverageZones?: string[];
    },
  ): Promise<SuperAgent> {
    const sa = await this.superAgentRepo.findOne({
      where: { id: superAgentId },
    });
    if (!sa) throw new NotFoundException('Super Agent hajapatikana');
    (sa as any).hubCity = dto.hubCity;
    (sa as any).hubName = dto.hubName;
    (sa as any).hubAddress = dto.hubAddress || null;
    (sa as any).coverageZones = dto.coverageZones || [];
    return this.superAgentRepo.save(sa);
  }

  async adminGetHubSummary(): Promise<
    {
      city: string;
      count: number;
      agents: { id: number; name: string; hubName: string }[];
    }[]
  > {
    const all = await this.superAgentRepo.find({
      where: { status: 'approved' as any },
      relations: { user: true },
    });
    const cities: Record<string, any> = {};
    for (const sa of all) {
      const city = (sa as any).hubCity || sa.city || 'Haijapewa';
      if (!cities[city]) cities[city] = { city, count: 0, agents: [] };
      cities[city].count++;
      cities[city].agents.push({
        id: sa.id,
        name: (sa as any).businessName || sa.user?.name || '—',
        hubName: (sa as any).hubName || '—',
      });
    }
    return Object.values(cities);
  }
}
