import { randomBytes, createHash } from 'crypto';
import { withSale } from '../pricing/sale-price';
import { FEE_LOCKED_TEXT, lockedAccounts } from '../kentexa-fee/paid-up-gate';
import { agentHoldsDelivery, completeSettledSellerShipments, recordSellerCodReceived } from './order-delivery-sync';
import { Cron } from '@nestjs/schedule';
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
  Optional,
} from '@nestjs/common';
import { ShipmentActivationService } from '../shipments/shipment-activation.service';
import { PickupTasksService } from '../shipments/pickup-tasks.service';
import { LogisticsServiceOfferService } from '../transport/logistics-service-offer.service';
import { OfficeBodaFeeService } from '../super-agents/office-boda-fee.service';
import { engineDeliveryFees, OfficePick } from './engine-delivery-price';
import { samePlace, geoPoint } from '../location-intelligence/place-match';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, EntityManager } from 'typeorm';
import {
  Order,
  OrderStatus,
  PaymentStatus,
  EscrowStatus,
  OrderSource,
  OrderPaymentMethod,
} from './entities/order.entity';
import { CreateOrderDto, CheckoutPaymentMethod } from './dto/create-order.dto';
import { CreateCheckoutDto, CheckoutLipaProofDto } from './dto/create-checkout.dto';
import {
  NoticeOrder,
  buildSellerCheckoutMessage,
  checkoutTotal,
  groupDirectOrdersBySeller,
  sellerCheckoutExpiry,
  sellerCheckoutLink,
  signSellerCheckoutShortToken,
  verifyAnySellerCheckoutToken,
  whatsappLink,
} from './seller-checkout-notice';
import {
  DIRECT_PAYMENT_MESSAGES, DIRECT_PAYMENT_MODE, DirectPaymentMethod, directPaymentOptions,
  soldOutMessage, shortStockMessage,
  isDirectPaymentOrder, isSameRegion, marketplacePaymentMode,
} from './direct-payment';
import { ProductsService } from '../products/products.service';
import { InventoryMovementReason } from '../inventory/entities/inventory-movement.entity';
import { PosStockAllocation, PosStockAllocationMode, PosStockAllocationStatus } from '../inventory/entities/pos-stock-allocation.entity';
import { User, UserRole } from '../users/entities/user.entity';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { RoleContext } from '../role-context/role-context.types';
import { InvoicesService } from '../invoices/invoices.service';
import { Payout } from '../payouts/entities/payout.entity';
import { Review } from '../store/review.entity';
import {
  Parcel,
  ParcelStatus,
  ParcelTracking,
} from '../super-agents/entities/parcel.entity';
import { ParcelCustodyEvent } from '../super-agents/entities/parcel-custody-event.entity';
import { SuperAgent, SuperAgentStatus } from '../super-agents/entities/super-agent.entity';
import { Agent } from '../agents/entities/agent.entity';
import {
  AgentTransaction,
  AgentTransactionStatus,
} from '../agents/entities/agent-transaction.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { TransportAssignment } from '../transport/entities/transport-assignment.entity';
import { TransportProvider } from '../transport/entities/transport-provider.entity';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityCategory } from '../activity/entities/activity-event.entity';
import { ClassifiedInvoiceRequest } from '../classifieds/entities/classified-invoice-request.entity';
import { Classified, ClassifiedStatus } from '../classifieds/entities/classified.entity';
import { CodCalculationService } from '../cod/cod-calculation.service';
import { Brand } from '../brands/entities/brand.entity';
import { CheckoutRequest, CheckoutRequestLine, CheckoutRequestLineStatus, CheckoutRequestStatus } from './entities/checkout-request.entity';
import { hashCheckoutPayload } from './checkout-idempotency';

import { ParcelCollectionsService } from '../parcel-collections/parcel-collections.service';
import { SmsService } from '../sms/sms.service';
import { BusinessCustomerService } from '../business/business-customer.service';
import { ConversationService } from '../business/conversation.service';
import { SellerScopeService, SellerScope, assertResourceInBusinessScope } from '../business/seller-scope.service';
import { InAppNotificationService } from '../notifications/in-app-notification.service';
import { ReputationService } from '../reputation/reputation.service';
import { ReputationEventType } from '../reputation/entities/reputation-event.entity';
import { WalletService } from '../wallet/wallet.service';
import { OrderReleaseService } from '../money-routing/order-release.service';
import { ownershipFlag } from '../ownership/ownership-feature-flags.service';
import { MoneyRoutingBlockedException } from '../money-routing/order-routing-target';
import { CommerceProfilesService } from '../commerce-profiles/commerce-profiles.service';
import { CommerceProfileScopeService } from '../commerce-profiles/commerce-profile-scope.service';
import { CommerceProfileType } from '../commerce-profiles/entities/commerce-profile.entity';
import { FRONTEND_URL } from '../config/urls.config';
import { CommunicationEngineService } from '../communication/communication-engine.service';
import { PaymentEvidenceService } from '../payments/payment-evidence.service';
import { linkIntakeShipmentWithin } from '../shipments/intake-shipment';
import { formatWaybill, normalizeWaybill } from '../shipments/waybill';
import { parseOrderIdParam } from '../common/utils/order-id.util';
import { ensureOrderParcel, ensureOrderParcelWithin } from './order-parcel';
import { LIPA_PROOF_REF, signedLipaProofUrl } from './lipa-proof';
import { cleanSource, resaleForOrder, resellerProfit } from '../resale/resale-rules';
// Timed jobs run on Tanzania time (owner 2026-11-09; the server runs on UTC).
import { TANZANIA_TZ } from '../dispatch-reminders/dispatch-reminders.config';


// Ada ya KenteXa (owner approved 2026-11-03): a marketplace order pays 2% of the product
// price, nothing else (no TZS 1,000 tracking fee, no category %). The seller is billed by
// KentexaFeeService once the order is done; these numbers are what the order shows.
export const MARKETPLACE_FEE_RATE = 2;
const calcCommission = (baseAmount: number, _category: string) => {
  const rate = MARKETPLACE_FEE_RATE;
  const platformFee = parseFloat(((baseAmount * rate) / 100).toFixed(2));
  const sellerAmount = parseFloat((baseAmount - platformFee).toFixed(2));
  return { rate, platformFee, sellerAmount };
};

/** create() options used by createCheckout() / quoteCheckout() only. */
// TypeORM's transaction query path can return either raw rows or [rows, rowCount].
// Normalize both so row locks and RETURNING checks never mistake an empty rows array for a row.
function queryRows<T = any>(result: any): T[] {
  return Array.isArray(result?.[0]) ? result[0] : result;
}

interface CreateOrderOptions {
  /** Part of POST /orders/checkout: the seller gets ONE notice for the checkout, not one per order. */
  checkout?: boolean;
  /** Lipa Namba proof the buyer sent; required for a Lipa Namba order. */
  lipaProof?: { url: string; reference: string | null } | null;
  /** Pricing only (quoteCheckout): no proof needed yet, nothing is written. */
  quote?: boolean;
  /** The place the buyer picked at checkout: the engine prices from it (owner 2026-11-09). */
  place?: CheckoutPlace | null;
  /** Durable checkout line, completed atomically with order and stock allocation. */
  checkoutRequestLineId?: number;
  checkoutRequestClaimToken?: string;
}

/** What the checkout asks the engine with (owner 2026-11-09: one engine, the exact office price). */
export interface DeliveryMethodsOptions {
  quantity?: number;
  place?: Pick<CheckoutPlace, 'regionName' | 'districtId' | 'wardId' | 'regionId'> | null;
}

/** The buyer's picked place as the engine's place reference (tz_seed ward / district / region). */
const checkoutPlaceRef = (p?: DeliveryMethodsOptions['place']) => {
  if (!p) return null;
  const [kind, id] = p.wardId ? ['ward', p.wardId] : p.districtId ? ['district', p.districtId] : p.regionId ? ['region', p.regionId] : [null, null];
  return kind ? { providerKey: 'tz_seed', providerPlaceId: `${kind}:${id}` } : null;
};

/** The one delivery place picked at checkout. Its label is the only location saved, sent and shown. */
interface CheckoutPlace {
  regionId: number;
  regionName: string;
  districtId: number | null;
  districtName: string | null;
  wardId: number | null;
  wardName: string | null;
  label: string;
}


@Injectable()
export class OrdersService {
  constructor(
    @InjectRepository(Order) private repo: Repository<Order>,
    @InjectRepository(User) private userRepo: Repository<User>,
    @InjectRepository(Payout) private payoutRepo: Repository<Payout>,
    @InjectRepository(Parcel) private parcelRepo: Repository<Parcel>,
    @InjectRepository(Brand) private brandRepo: Repository<Brand>,
    @InjectRepository(ParcelTracking)
    private parcelTrackingRepo: Repository<ParcelTracking>,
    @InjectRepository(SuperAgent)
    private superAgentRepo: Repository<SuperAgent>,
    @InjectRepository(Agent) private agentRepo: Repository<Agent>,
    @InjectRepository(AgentTransaction)
    private agentTransactionRepo: Repository<AgentTransaction>,
    @InjectRepository(Review) private reviewRepo: Repository<Review>,
    @InjectRepository(TransportAssignment)
    private transportAssignmentRepo: Repository<TransportAssignment>,
    @InjectRepository(TransportProvider)
    private transportProviderRepo: Repository<TransportProvider>,
    @InjectRepository(ClassifiedInvoiceRequest)
    private classifiedInvoiceRepo: Repository<ClassifiedInvoiceRequest>,
    @InjectRepository(Classified)
    private classifiedRepo: Repository<Classified>,
    private productsService: ProductsService,
    private invoicesService: InvoicesService,
    private notificationsService: NotificationsService,
    private reputationService: ReputationService,
    private collectionsService: ParcelCollectionsService,
    private smsService: SmsService,
    private businessCustomerService: BusinessCustomerService,
    private conversationService: ConversationService,
    private inAppNotif: InAppNotificationService,
    private sellerScope: SellerScopeService,
    private walletService: WalletService,
    private commerceProfiles: CommerceProfilesService,
    private profileScope: CommerceProfileScopeService,
    private activityEvents: ActivityEventService,
    private codCalculation: CodCalculationService,
    private communicationEngine: CommunicationEngineService,
    private paymentEvidence: PaymentEvidenceService,
    private orderRelease: OrderReleaseService,
    @Optional() private shipmentActivation?: ShipmentActivationService,
    @Optional() private serviceOffers?: LogisticsServiceOfferService,
    @Optional() private bodaRateCard?: OfficeBodaFeeService,
    @Optional() private pickupTasks?: PickupTasksService,
  ) {}

  /** S0 shared guard — every checkout->fulfilment/COD-collection transition on Order goes through this. */
  private async assertVerifiedPaymentEvidence(order: Order, message: string): Promise<void> {
    const evidence = await this.paymentEvidence.check({
      id: order.id,
      source: order.source,
      paymentMethod: order.paymentMethod,
      totalAmount: order.totalAmount,
      codUpfrontAmount: (order as any).codUpfrontAmount,
      paymentMode: (order as any).paymentMode,
    });
    if (evidence.applicable && !evidence.sufficient) {
      throw new BadRequestException(message);
    }
  }

  // If this order was created from a paid Manual Classified Invoice
  // (classifieds.service.ts setShippingMethod()) and just completed, the
  // listing has now actually sold — move it out of ACTIVE so it stops
  // showing as available. Called from every OrderStatus.COMPLETED write
  // site below (buyerConfirm, confirmViaToken, autoConfirmDeliveredOrders,
  // resolveDispute's seller-favor branch) since there's no single shared
  // "order completed" choke point among them. A no-op for every other
  // order type (find returns null immediately).
  private async markClassifiedSoldIfLinked(orderId: number): Promise<void> {
    try {
      const invoice = await this.classifiedInvoiceRepo.findOne({
        where: { order: { id: orderId } },
        relations: { classified: true },
      });
      if (!invoice?.classified) return;
      if (invoice.classified.status !== ClassifiedStatus.ACTIVE) return;
      await this.classifiedRepo.update(invoice.classified.id, {
        status: ClassifiedStatus.SOLD,
      });
    } catch (e) {
      console.error('markClassifiedSoldIfLinked failed:', e.message);
    }
  }

  // ── Price and payment terms of one order line ────────────────────────────
  // Shared by create() and quoteCheckout(), so the amount the buyer is asked to
  // pay by Lipa Namba is exactly the amount the order will carry.
  private async priceOrder(product: any, dto: CreateOrderDto, opts: CreateOrderOptions = {}) {
    const basePrice = Number(product.basePrice || 0);

    // Release F (MARKETPLACE_PAYMENT_MODE): in cod_lipa the buyer pays the seller directly. The
    // server decides "same city" and which ways to pay are allowed; the checkout only shows them.
    const paymentMode = marketplacePaymentMode();
    let direct: { method: DirectPaymentMethod; sameCity: boolean } | null = null;
    let lipaNamba: { number: string; name: string | null } | null = null;
    if (paymentMode === 'cod_lipa') {
      const ctx = await this.directPaymentContext(product, dto.regionId ?? null);
      const chosen = dto.paymentMethod;
      if (chosen === CheckoutPaymentMethod.ONLINE) throw new BadRequestException(DIRECT_PAYMENT_MESSAGES.onlineHidden);
      if (!chosen) {
        throw new BadRequestException(ctx.options.length ? DIRECT_PAYMENT_MESSAGES.methodRequired : DIRECT_PAYMENT_MESSAGES.noWay);
      }
      if (!ctx.options.includes(chosen as DirectPaymentMethod)) {
        throw new BadRequestException(chosen === CheckoutPaymentMethod.COD ? DIRECT_PAYMENT_MESSAGES.codNotHere : DIRECT_PAYMENT_MESSAGES.noLipaNamba);
      }
      direct = { method: chosen as DirectPaymentMethod, sameCity: ctx.sameCity };
      lipaNamba = ctx.lipaNamba;
      // Lipa Namba: no order exists until the buyer has paid and sent proof (createCheckout()).
      if (direct.method === 'lipa_namba' && !opts.lipaProof && !opts.quote) {
        throw new BadRequestException(DIRECT_PAYMENT_MESSAGES.lipaProofRequired);
      }
    } else if (dto.paymentMethod === CheckoutPaymentMethod.LIPA_NAMBA) {
      throw new BadRequestException(DIRECT_PAYMENT_MESSAGES.noLipaNamba);
    }

    // Checkout DTO Integrity hotfix. shippingMethod is a real, typed DTO
    // field now, but a syntactically valid key must still be ELIGIBLE for
    // this product/delivery address — validated against the same authority
    // the checkout UI itself calls to list options (getDeliveryMethods()),
    // never a second, static ruleset. Omitted -> falls back to the
    // product's own default, unchanged from before this hotfix.
    // Typed as string, not ShippingMethod: chosenMethod's real runtime
    // domain ('boda'/'kentexa_delivery'/'bus'/'courier'/'agent'/'direct')
    // has always been broader than Product.shippingMethod's own ShippingMethod
    // enum ('direct'|'agent' only) -- this was previously masked by the
    // removed (dto as any) cast collapsing the whole expression to `any`.
    let chosenMethod: string = product.shippingMethod || 'agent';
    // Owner 2026-10-25: "seller should no longer set price". Delivery through the
    // KenteXa network is priced by the shipment engine (offices, agents and
    // transporters, their own prices), recomputed here on the server - never the
    // seller's product fee and never a client-submitted amount. The checkout UI lists
    // the same methods (getDeliveryMethods), so what the buyer saw is what is charged.
    let engineFee: number | null = null;
    // The office the buyer's fee came from, kept on the order (owner 2026-11-09).
    let shippingQuote: (OfficePick & { at: string }) | null = null;
    const sellerDelivers = chosenMethod === 'direct' && !dto.shippingMethod;
    if ((product as any).productType !== 'digital' && !sellerDelivers) {
      const { methods } = await this.getDeliveryMethods(dto.deliveryAddress || '', dto.productId,
        { quantity: dto.quantity, place: opts.place ?? null });
      const wanted = dto.shippingMethod || chosenMethod;
      // Owner 2026-10-25 (repeated 2026-10-27): no transport is never a block. When the way the
      // checkout asked for is not offered for this address (e.g. no office priced the trip yet),
      // the order is still placed with what the server does offer for it - where KenteXa has no
      // transport yet that is "Muuzaji atapanga usafiri" (the seller ships their own way).
      const method: any = methods.find((m: any) => m.key === wanted) || methods[0];
      if (!method) throw new BadRequestException('Hakuna usafiri kwenda mahali hapo kwa sasa. Jaribu tena baadaye.');
      chosenMethod = method.key;
      engineFee = Number(method.fee) || 0;
      shippingQuote = method.office ? { ...method.office, at: new Date().toISOString() } : null;
    }

    let deliveryFee: number;
    if (engineFee != null) {
      deliveryFee = engineFee;
    } else {
      // The seller's own delivery (shippingMethod 'direct'): the seller's own figure.
      deliveryFee = Number(product.deliveryFee || 0);
    }

    // Layer 1 seller verification — digital products (eBooks/PDFs/etc)
    // have nothing to ship, so nothing to charge or collect for.
    const isDigitalProduct = (product as any).productType === 'digital';
    if (isDigitalProduct) deliveryFee = 0;

    // 'agent'/'bus'/'courier' are the intercity shipping methods (see the
    // COD comment further below); everything else ('boda', 'kentexa_delivery',
    // 'direct') is same-city. Computed here (moved up from its original spot
    // below) because the collection-intent gate immediately following needs
    // it — collection pickup is an intercity-agent concept only, never
    // something a same-city boda/Kentexa Delivery order offers.
    const isIntercity = ['agent', 'bus', 'courier'].includes(chosenMethod);

    // ── Collection fee — added to total when seller requests agent pickup ────
    // Buyer pays this as part of delivery, seller not penalised for rural
    // area. needsCollection/isRuralCollection are legitimate buyer-declared
    // intent (real, typed DTO fields), but the frontend's own rule
    // (needsCollection && !isSameCity, i.e. intercity only) must be
    // enforced server-side too — the backend must not rely on the client to
    // have honored it. A same-city (boda/Kentexa Delivery) order requesting
    // collection is silently normalized to "no collection" rather than
    // trusted or rejected outright, matching how every other
    // buyer-declared-but-contextually-inapplicable intent is already
    // handled in this method (e.g. isDigitalProduct zeroing deliveryFee
    // above) rather than failing the whole checkout over it.
    // isRuralCollection has no effect at all unless collection is both
    // requested AND actually eligible. The FEE itself remains a fixed,
    // server-derived rate — never a client-submitted amount.
    const needsCollection = !isDigitalProduct && isIntercity && Boolean(dto.needsCollection);
    const isRuralCollection = needsCollection && Boolean(dto.isRuralCollection);
    const collectionFee = needsCollection ? (isRuralCollection ? 3000 : 1500) : 0;

    // An engine price is for the whole parcel (priced on its total weight), paid once - never
    // once per item (owner 2026-11-09). The seller's own per-item fee stays per item.
    const deliveryAmount = engineFee != null ? deliveryFee : deliveryFee * dto.quantity;
    const baseAmount = basePrice * dto.quantity;
    const totalAmount = baseAmount + deliveryAmount + collectionFee;
    const category = product.category || 'general';
    const commission = calcCommission(baseAmount, category);

    // ── Cash on Delivery ─────────────────────────────────────────────────────
    // isIntercity is computed above now (the collection-intent gate needs
    // it first). Digital products have nothing to deliver, so COD never
    // applies to them.
    //
    // codEnabled is the seller's own explicit, product-level permission —
    // never assumed. Checked server-side (never trust the frontend, which
    // only hides the COD option as a UX nicety) so a direct API call can't
    // force COD onto a product the seller never opted into.
    const buyerRequestedCod = dto.paymentMethod === CheckoutPaymentMethod.COD;
    if (buyerRequestedCod && !isDigitalProduct && !(product as any).codEnabled) {
      throw new BadRequestException(
        'This product does not support Cash on Delivery',
      );
    }
    const isCod = !isDigitalProduct && buyerRequestedCod;
    let codUpfrontAmount: number | null = null;
    let codRemainingBalance: number | null = null;
    if (isCod && direct) {
      // Release F: paid by hand on delivery, all of it, to the seller. No deposit exists.
      codUpfrontAmount = 0;
      codRemainingBalance = totalAmount;
    } else if (isCod) {
      const codResult = this.codCalculation.calculate({
        basePrice: totalAmount,
        deliveryFee: 0, // already folded into totalAmount above
        isIntercity,
      });
      codUpfrontAmount = codResult.upfrontRequired;
      codRemainingBalance = codResult.remainingBalance;
    }
    // Zero-upfront COD (same-city, by default policy) has no online
    // payment step at all — the order goes straight to PREPARING instead
    // of waiting on a payment that was never going to happen through the
    // gateway. Every other case (ONLINE, or COD with a real upfront
    // requirement) keeps the existing PENDING_PAYMENT gate unchanged.
    const codSkipsPayment = isCod && codUpfrontAmount === 0;

    return {
      direct, lipaNamba, chosenMethod, needsCollection, isRuralCollection, collectionFee, totalAmount,
      baseAmount, deliveryAmount, commission, isCod, codUpfrontAmount, codRemainingBalance, codSkipsPayment, shippingQuote,
    };
  }

  // ── Create Order ──────────────────────────────────────────────────────────
  /**
   * One order line, one atomic stock deduction and one immutable allocation.
   * Unconfigured/prepared products retain the legacy shared Product.stock path.
   * Activated products must use their explicitly selected online fulfilment location.
   */
  private async deductOrderStockWithinTransaction(
    manager: EntityManager,
    productId: number,
    quantity: number,
    orderId: number,
    userId: number,
    options: {
      reason?: InventoryMovementReason;
      stockLocationId?: number | null;
      requireExplicitLocation?: boolean;
    } = {},
  ): Promise<{
    movementId: number;
    stockMode: PosStockAllocationMode;
    stockLocationId: number | null;
    soldOut: boolean;
  }> {
    const reason = options.reason ?? InventoryMovementReason.KENTEXA_ONLINE;
    const [product] = queryRows(await manager.query(
      `SELECT id,stock,"sellerId","workspaceId" FROM public.product WHERE id=$1::int FOR UPDATE`,
      [productId],
    ));
    if (!product) throw new NotFoundException('Product not found.');
    const [configuration] = queryRows(await manager.query(
      `SELECT status,"workspaceId","onlineFulfilmentLocationId"
         FROM public.pos_product_stock_configuration WHERE "productId"=$1::int`,
      [productId],
    ));

    if (!configuration || configuration.status === 'prepared') {
      if (options.stockLocationId != null) {
        throw new ConflictException('Location selection requires an activated location-managed product.');
      }
      const deduction = await this.productsService.decreaseStockWithMovement(
        productId, quantity, reason,
        { referenceType: 'order', referenceId: orderId, userId, manager },
      );
      if (!deduction.movement?.id) {
        throw new Error(`Checkout stock deduction did not create an inventory movement for order #${orderId}`);
      }
      return {
        movementId: Number(deduction.movement.id),
        stockMode: PosStockAllocationMode.LEGACY_SHARED,
        stockLocationId: null,
        soldOut: deduction.soldOut,
      };
    }

    if (configuration.status !== 'active') {
      throw new ConflictException('This product stock configuration is suspended; online checkout is blocked until it is reconciled.');
    }
    const workspaceId = Number(product.workspaceId);
    const configuredWorkspaceId = Number(configuration.workspaceId);
    const stockLocationId = options.stockLocationId ?? Number(configuration.onlineFulfilmentLocationId);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0 ||
      configuredWorkspaceId !== workspaceId || !Number.isSafeInteger(stockLocationId) || stockLocationId <= 0) {
      throw new ConflictException('Activated product has no valid workspace-scoped stock location.');
    }
    if (options.requireExplicitLocation && options.stockLocationId == null) {
      throw new ConflictException('Choose a stock location for this seller-created order.');
    }
    const deduction = await this.productsService.decreaseStockAtLocationWithMovement(
      productId, quantity, reason, stockLocationId, workspaceId,
      {
        referenceType: 'order', referenceId: orderId, userId, manager,
        locationPurpose: options.stockLocationId != null ? 'selected_location' : 'online_order',
      },
    );
    if (!deduction.movement?.id) {
      throw new Error(`Location stock deduction did not create an inventory movement for order #${orderId}`);
    }
    return {
      movementId: Number(deduction.movement.id),
      stockMode: PosStockAllocationMode.LOCATION_MANAGED,
      stockLocationId,
      soldOut: deduction.soldOut,
    };
  }

  async create(dto: CreateOrderDto, user: User, opts: CreateOrderOptions = {}) {
    const product = await this.productsService.findOne(dto.productId);
    if (!product.isAvailable || Number(product.stock) <= 0)
      throw new BadRequestException(soldOutMessage([product.name]));
    if (product.stock < dto.quantity)
      throw new BadRequestException(shortStockMessage(product.name, product.stock));

    // Snapshot only — see Order.brandId's own comment. Resolved once here
    // rather than joined at read time, so the name stays frozen even if
    // the Brand row is later renamed.
    const brandId = (product as any).brandId ?? null;
    const brandNameSnapshot = brandId
      ? (await this.brandRepo.findOne({ where: { id: brandId } }))?.name ?? null
      : null;

    // "Uza tena" (owner 2026-11-09): bought through a reseller's offer. The order stays the
    // supplier's own order; the buyer pays the reseller's price, checked again here.
    const resale = await resaleForOrder((sql, params) => this.repo.manager.query(sql, params),
      dto.resaleOfferId, product.id, user?.id ?? null);
    const pricedProduct = resale ? { ...product, basePrice: resale.resaleUnitPrice } : withSale(product);

    const {
      direct, chosenMethod, needsCollection, isRuralCollection, collectionFee, totalAmount,
      baseAmount, deliveryAmount, commission, isCod, codUpfrontAmount, codRemainingBalance, codSkipsPayment, shippingQuote,
    } = await this.priceOrder(pricedProduct, dto, opts);

    const order = this.repo.create({
      buyer: user,
      product,
      seller: product.seller ?? null,
      // Inherits the purchased product's own CommerceProfile context —
      // an order is about whichever profile the product was actually
      // listed under, not something the buyer selects. Null for products
      // that predate Product.commerceProfileId (profile-architecture-
      // audit-2026-08), same legacy-fallback convention as elsewhere.
      commerceProfileId: (product as any).commerceProfileId ?? null,
      // I2G: commerce/sender workspace inherited from the purchased Product's own stamped
      // workspace (a buyer-created order has no seller RoleContext). NULL when the product is unstamped.
      workspaceId: ownershipFlag('ORDER_WORKSPACE_STAMP') ? ((product as any).workspaceId ?? null) : null,
      brandId,
      brandNameSnapshot,
      productNameSnapshot: product.name,
      modelSnapshot: (product as any).model ?? null,
      skuSnapshot: (product as any).sku ?? null,
      variantAttributesSnapshot: (product as any).variantAttributes ?? null,
      quantity: dto.quantity,
      totalAmount,
      baseAmount,
      deliveryFeeAmount: deliveryAmount,
      shippingQuote,
      platformFeePercent: commission.rate,
      platformFeeAmount: commission.platformFee,
      agentCommissionAmount: 0,
      sellerAmount: commission.sellerAmount,
      deliveryAddress: dto.deliveryAddress,
      phone: dto.phone,
      recipientName: dto.recipientName || null,
      shippingMethod: chosenMethod,
      // A direct-payment order (cod_lipa) goes straight to PREPARING: the buyer pays the seller,
      // not KenteXa, so there is no payment step, no escrow and no payout (all NULL).
      status: codSkipsPayment || direct ? OrderStatus.PREPARING : OrderStatus.PENDING_PAYMENT,
      paymentStatus: PaymentStatus.PENDING,
      paymentMethod: direct
        ? (direct.method === 'cod' ? OrderPaymentMethod.COD : OrderPaymentMethod.LIPA_NAMBA)
        : (isCod ? OrderPaymentMethod.COD : OrderPaymentMethod.ONLINE),
      codUpfrontAmount,
      codRemainingBalance,
      codTermsAcceptedAt: isCod ? new Date() : null,
      escrowStatus: direct ? null : EscrowStatus.HOLDING,
      payoutStatus: direct ? null : 'pending',
      paymentMode: direct ? DIRECT_PAYMENT_MODE : null,
      sameCity: direct ? direct.sameCity : null,
      // Lipa Namba: the buyer's payment screenshot and optional reference, sent before the order existed.
      lipaProofUrl: opts.lipaProof?.url ?? null,
      lipaReference: opts.lipaProof?.reference ?? null,
      lipaConfirmedAt: opts.lipaProof ? new Date() : null,
      // Collection fields
      needsCollection: needsCollection,
      isRuralCollection: isRuralCollection,
      collectionFee: collectionFee > 0 ? collectionFee : null,
      sellerPickupAddress: needsCollection
        ? (dto as any).sellerPickupAddress || null
        : null,
      ...(resale ? {
        ...resale,
        resellerProfit: resellerProfit(resale.resaleUnitPrice, resale.supplierUnitPrice, dto.quantity),
        resaleSource: cleanSource(dto.resaleSource),
      } : {}),
    } as any);

    let saved: Order;
    let checkoutStockDepleted = false;
    if (opts.checkout) {
      // A checkout line is one durable unit: order, tracking number, shared-stock
      // deduction, exact movement allocation. The Product row lock in
      // InventoryService remains the serialization point for competing buyers.
      saved = await this.repo.manager.transaction(async (manager) => {
        if (opts.checkoutRequestLineId) {
          const claimed = queryRows(await manager.query(
            `SELECT id FROM checkout_request_line
             WHERE id = $1 AND status = $2 AND "claimToken" = $3
             FOR UPDATE`,
            [opts.checkoutRequestLineId, CheckoutRequestLineStatus.PROCESSING, opts.checkoutRequestClaimToken],
          ));
          if (!claimed.length) throw new ConflictException('Checkout line claim expired. Retry this checkout.');
        }
        const orderRepo = manager.getRepository(Order);
        const created = await orderRepo.save(order) as unknown as Order;
        const trackingNumber = `KTX-ORD-${created.id}`;
        await orderRepo.update(created.id, { trackingNumber });

        const deduction = await this.deductOrderStockWithinTransaction(
          manager, product.id, dto.quantity, created.id, user.id,
        );
        checkoutStockDepleted = deduction.soldOut;

        await manager.getRepository(PosStockAllocation).save(
          manager.getRepository(PosStockAllocation).create({
            orderId: created.id,
            productId: product.id,
            stockMode: deduction.stockMode,
            stockLocationId: deduction.stockLocationId,
            quantity: dto.quantity,
            deductionMovementId: deduction.movementId,
            reversalMovementId: null,
            status: PosStockAllocationStatus.ACTIVE,
            reversedAt: null,
            reversalError: null,
          }),
        );
        if (opts.checkoutRequestLineId) {
          await manager.getRepository(CheckoutRequestLine).update(
            { id: opts.checkoutRequestLineId, status: CheckoutRequestLineStatus.PROCESSING, claimToken: opts.checkoutRequestClaimToken },
            { status: CheckoutRequestLineStatus.CREATED, claimToken: null, orderId: created.id, errorCode: null },
          );
        }
        created.trackingNumber = trackingNumber;
        return created;
      });
    } else {
      saved = await this.repo.manager.transaction(async (manager) => {
        const orderRepo = manager.getRepository(Order);
        const created = await orderRepo.save(order) as unknown as Order;
        const trackingNumber = `KTX-ORD-${created.id}`;
        await orderRepo.update(created.id, { trackingNumber });
        const deduction = await this.deductOrderStockWithinTransaction(
          manager, product.id, dto.quantity, created.id, user.id,
        );
        checkoutStockDepleted = deduction.soldOut;
        await manager.getRepository(PosStockAllocation).save(
          manager.getRepository(PosStockAllocation).create({
            orderId: created.id,
            productId: product.id,
            stockMode: deduction.stockMode,
            stockLocationId: deduction.stockLocationId,
            quantity: dto.quantity,
            deductionMovementId: deduction.movementId,
            reversalMovementId: null,
            status: PosStockAllocationStatus.ACTIVE,
            reversedAt: null,
            reversalError: null,
          }),
        );
        created.trackingNumber = trackingNumber;
        return created;
      });
    }
    if (checkoutStockDepleted) {
      await this.productsService.notifyStockDepleted(product.id);
    }

    // Resolve the seller's CommerceProfile so this event is aggregatable by
    // business identity (Phase 2 of the intelligence architecture) — Order
    // has no direct CommerceProfile link, only a seller User relation.
    const sellerProfile = product.seller
      ? await this.commerceProfiles
          .findForUserByType(product.seller.id, CommerceProfileType.BUSINESS)
          .catch(() => null)
      : null;
    this.activityEvents.record({
      eventType: 'ORDER_CREATED',
      category: ActivityCategory.COMMERCE,
      actorId: user.id,
      actorType: 'buyer',
      businessId: sellerProfile?.id ?? null,
      relatedUserId: product.seller?.id ?? null,
      targetType: 'order',
      targetId: saved.id,
      metadata: { productId: product.id, quantity: dto.quantity, totalAmount },
    });
    let invoiceNumber: string | null = null;
    // Release F: a direct-payment order is never paid to KenteXa, so it gets no KenteXa invoice
    // ("pay this to KenteXa") and no seller payout row (KenteXa owes the seller nothing).
    if (!direct) try {
      const invoice = await this.invoicesService.createForOrder(saved);
      invoiceNumber = invoice.invoiceNumber;
    } catch (err) {
      // Previously this was silently swallowed, which left the order in a
      // state where checkout's "Pay Online" button had no invoice number to
      // send — the buyer would see "Invoice number is required" with no way
      // to recover. We now log the full error so this is diagnosable, and
      // the payment endpoint has a self-healing fallback (by orderId) so a
      // transient invoice-creation failure here doesn't permanently strand
      // the order — see customerPayInvoice() in payments.service.ts.
      console.error(
        `Invoice creation failed for order #${saved.id}:`,
        err.message,
        err.stack,
      );
    }

    if (product.seller && !direct) {
      try {
        await this.payoutRepo.save(
          this.payoutRepo.create({
            seller: product.seller,
            order: saved,
            orderTotal: totalAmount,
            platformFeeAmount: commission.platformFee,
            agentCommission: 0,
            sellerAmount: commission.sellerAmount,
            status: 'pending',
          } as any),
        );
      } catch (err) {
        console.error('Payout creation failed:', err.message);
      }
    }

    // Order placed — email only
    await this.notificationsService.orderPlaced(
      { email: user.email, name: user.name },
      saved.id,
      product.name,
      totalAmount,
    );

    // Zero-upfront COD (same-city, by default policy) has no payment
    // gateway event to hang a confirmation SMS off of — this is the only
    // place that transition happens, so it's the only place that can tell
    // the buyer their order is confirmed and the full amount is due at
    // delivery. No growth-invite wrapper here: placing an online order
    // already requires a Kentexa account, so this buyer is never
    // unregistered.
    if (codSkipsPayment && dto.phone) {
      this.smsService
        .sendSms(
          dto.phone,
          `KenteXa: Oda #${saved.id} imethibitishwa. Hakuna malipo ya awali yanayohitajika. Utalipa TZS ${totalAmount.toLocaleString()} wakati wa kupokea.` +
            (dto.deliveryAddress ? ` Mahali: ${dto.deliveryAddress}` : ''),
        )
        .catch((e) => console.error('COD confirmation SMS failed (non-critical):', e.message));
    }

    // Auto-assign to daily batch if buyer chose KenteXa delivery
    let batchInfo: any = null;
    if (chosenMethod === 'kentexa_delivery') {
      try {
        // DailyBatchesService is imported lazily to avoid circular dependency
        // We store a flag on the order — batch assignment happens via webhook/cron
        // For now, we store shippingMethod as 'kentexa_delivery' and the
        // dispatcher can assign it via GET /daily-batches/assign/:orderId
        await this.repo.update(saved.id, {
          shippingNote: 'Assigned for KenteXa Dar batch delivery',
        });
        batchInfo = {
          message: 'Order queued for KenteXa batch delivery',
          orderId: saved.id,
        };
      } catch (err) {
        console.error('Batch auto-assign failed:', err.message);
      }
    }

    // One KenteXa waybill from the start (owner 2026-10-24): a confirmed order
    // that travels through the network gets its Parcel now, not at the counter.
    // Never blocks the order; the counter's receive step still creates it if this fails.
    try {
      await this.repo.manager.transaction((m) => ensureOrderParcelWithin(m, saved.id, { actorUserId: user.id }));
    } catch (e) {
      console.warn(`Order #${saved.id} waybill not created yet:`, (e as any)?.message);
    }

    // ── Create collection request if seller needs agent pickup ───────────────
    if (needsCollection) {
      try {
        const sellerCity =
          (product.seller as any)?.businessLocation?.split(',')[0]?.trim() ||
          (product as any).sellerCity ||
          'Unknown';
        await this.collectionsService.createCollectionRequest(
          saved,
          (dto as any).sellerPickupAddress ||
            (product.seller as any)?.sellerPickupAddress ||
            (product.seller as any)?.businessLocation ||
            '',
          sellerCity,
          isRuralCollection,
          collectionFee,
        );
      } catch (err) {
        console.error(
          `Collection request failed for order #${saved.id}:`,
          err.message,
        );
      }
    }

    // Auto-assign origin Super Agent for intercity orders
    // for the seller's city and link them to the order automatically.
    // This removes the need for admin to manually match agents to orders.
    if (chosenMethod === 'agent') {
      try {
        const sellerCity =
          (product.seller as any)?.businessLocation?.split(',')[0]?.trim() ||
          'Dar es Salaam';
        const originAgent = await this.superAgentRepo.findOne({
          where: { city: sellerCity, status: 'active' as any, isTrainingOffice: false },
          order: {
            rating: 'DESC',
            totalParcelsDelivered: 'DESC',
          },
        });
        if (originAgent) {
          await this.repo.update(saved.id, {
            originSuperAgentId: originAgent.id,
          } as any);
        }

        // Also look up the destination city Super Agent based on delivery address
        const destCity =
          dto.deliveryAddress
            ?.split(',')
            .map((p: string) => p.trim())
            .find((p: string) => p.length > 2) || null;
        if (destCity && destCity !== sellerCity) {
          const destAgent = await this.superAgentRepo.findOne({
            where: { city: destCity, status: 'active' as any, isTrainingOffice: false },
            order: {
              rating: 'DESC',
              totalParcelsDelivered: 'DESC',
            },
          });
          if (destAgent) {
            await this.repo.update(saved.id, {
              destinationSuperAgentId: destAgent.id,
            } as any);
          }
        }
      } catch (err) {
        console.error(
          'Super Agent auto-assign failed (non-critical):',
          err.message,
        );
      }
    }

    // ── Auto-create/update BusinessCustomer record ─────────────────────────
    // This is how sellers get their CRM populated automatically
    // No manual work needed — every order auto-updates the customer database
    try {
      const sellerId: number | undefined =
        (saved.seller as any)?.id ?? (product.seller as any)?.id;
      if (sellerId) {
        const customer = await this.businessCustomerService.upsertFromOrder({
          sellerId,
          userId: user.id || null,
          name:
            (dto as any).recipientName ||
            user.name ||
            (dto as any).manualBuyerName ||
            'Mteja',
          phone: (dto as any).phone || user.phone || null,
          email: user.email || null,
          address: (dto as any).deliveryAddress || null,
          district: (dto as any).districtName || null,
          region: (dto as any).regionName || null,
          orderAmount: Number(saved.totalAmount || 0),
          channel: 'kentexa',
        });

        // Drop a system message into the buyer↔seller conversation so
        // "where's my order" has somewhere natural to be asked — this was
        // ConversationService.addOrderMessage()'s whole reason for existing,
        // it was just never actually called from here. Uses the normal
        // get-or-create path (now race-safe via the DB unique index), so
        // this reuses whatever thread already exists rather than forking a
        // new one, and only ever creates a thread scoped to no specific
        // CommerceProfile (a real product-page "Message Seller" click that
        // set one takes precedence over this generic order-context one).
        try {
          const convo = await this.conversationService.getOrCreateConversation(
            sellerId,
            customer.id,
          );
          await this.conversationService.addOrderMessage(convo.id, {
            id: saved.id,
            trackingNumber: saved.trackingNumber || '',
            totalAmount: Number(saved.totalAmount || 0),
            status: saved.status,
          });
          // Same thread, right after the order card — invoiceNumber is set
          // further up this method only when createForOrder() succeeded.
          if (invoiceNumber) {
            await this.conversationService.addInvoiceMessage(convo.id, {
              invoiceNumber,
              amount: Number(saved.totalAmount || 0),
              paid: false,
              orderId: saved.id,
            });
          }
        } catch (e: any) {
          console.error(
            'Order system message failed (non-critical):',
            e.message,
          );
        }
      }
    } catch (e) {
      console.error(
        'BusinessCustomer upsert failed (non-critical):',
        e.message,
      );
    }

    // Notify seller of new order (a direct-payment checkout sends ONE notice
    // per seller instead, from notifySellersOfDirectCheckout()).
    try {
      if (saved.seller?.id && !(opts.checkout && direct)) {
        // "Uza tena": the seller's message names the reseller (short) so the order is clear.
        let resellerLabel: string | null = null;
        if (resale?.resellerUserId) {
          const [ru] = await this.repo.manager
            .query(`SELECT name FROM public."user" WHERE id = $1::int`, [resale.resellerUserId])
            .catch(() => []);
          resellerLabel = shortResellerName(ru?.name);
        }
        await this.inAppNotif.orderPlacedById(
          saved.seller.id,
          saved.id,
          saved.trackingNumber || `KTX-ORD-${saved.id}`,
          saved.product?.name || (saved as any).manualProductName || 'Bidhaa',
          (saved as any).commerceProfileId ?? null,
          resellerLabel,
        );
      }
    } catch {
      /* non-critical */
    }

    // "Uza tena": the reseller hears that their link sold (their profit is owed after delivery).
    if (resale) {
      this.inAppNotif.notify({
        userId: resale.resellerUserId,
        type: 'resale_profit',
        title: 'Kiungo chako kimeuza',
        body: `${product.name}: oda #${saved.id}. Faida yako TZS ${Math.round(resellerProfit(resale.resaleUnitPrice, resale.supplierUnitPrice, dto.quantity)).toLocaleString('en-US')} baada ya mteja kupokea.`,
        actionPage: 'MyResales',
        orderId: saved.id,
        sourceType: 'order',
        sourceId: saved.id,
      }).catch(() => undefined);
    }

    // 🔔 In-app + push for the BUYER — via the Communication Engine (Phase
    // C). The seller leg above already works via orderPlacedById; the
    // buyer previously got only the email at line ~397, never an in-app
    // notification, so this is purely the missing leg.
    try {
      if (saved.buyer?.id) {
        await this.communicationEngine.dispatch({
          eventType: 'ORDER_PLACED',
          sourceType: 'order',
          sourceId: saved.id,
          recipients: [
            {
              userId: saved.buyer.id,
              role: 'buyer',
              actionPage: 'MyOrders',
              actionParam: String(saved.id),
            },
          ],
          context: {
            orderId: saved.id,
            productName:
              saved.product?.name || (saved as any).manualProductName || 'Bidhaa',
          },
        });
      }
    } catch (err: any) {
      console.error(
        `Communication engine dispatch failed for placed order #${saved.id}:`,
        err.message,
      );
    }

    return { ...saved, invoiceNumber, batchInfo };
  }

  // ── Checkout: the whole cart in one request ──────────────────────────────────
  // Same rules as before: every item goes through create() with the same shared
  // fields, in cart order. On top, ONE seller notice per seller for the
  // direct-payment (cod_lipa) orders of this checkout. If an item fails, the
  // orders already created stay (as with the old per-item loop), their sellers
  // are still told, and the error is returned to the buyer.
  //
  // Every item is checked (still offered, enough stock) before ANY order exists;
  // a sold-out item refuses the whole checkout and names it, so the buyer's cart
  // can drop it. Lipa Namba: the orders are created only here, once, with the
  // buyer's payment proof attached (one screenshot per seller).
  async createCheckout(dto: CreateCheckoutDto, user: User) {
    // Requests without a client key retain the established one-shot behaviour.
    if (!dto.checkoutKey) return this.runCheckout(dto, user);

    const payloadHash = hashCheckoutPayload(dto);
    const request = await this.repo.manager.transaction(async (manager) => {
      // The unique buyer/key index arbitrates simultaneous first submissions.
      await manager.query(
        `INSERT INTO checkout_request ("buyerId", "checkoutKey", "payloadHash", "status", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, NOW(), NOW())
         ON CONFLICT ("buyerId", "checkoutKey") DO NOTHING`,
        [user.id, dto.checkoutKey, payloadHash, CheckoutRequestStatus.PROCESSING],
      );
      const rows = queryRows(await manager.query(
        `SELECT id, "payloadHash", status FROM checkout_request
         WHERE "buyerId" = $1 AND "checkoutKey" = $2 FOR UPDATE`,
        [user.id, dto.checkoutKey],
      ));
      const row = rows[0];
      if (!row) throw new ConflictException('Unable to acquire checkout request. Please retry.');
      if (row.payloadHash !== payloadHash) {
        throw new ConflictException('This checkout key was already used with different checkout details.');
      }

      const lineRepo = manager.getRepository(CheckoutRequestLine);
      for (let i = 0; i < dto.items.length; i++) {
        const item = dto.items[i];
        const lineHash = createHash('sha256')
          .update(JSON.stringify({
            productId: item.productId,
            quantity: item.quantity,
            resaleOfferId: item.resaleOfferId ?? null,
            resaleSource: item.resaleSource ?? null,
          }), 'utf8').digest('hex');
        await manager.query(
          `INSERT INTO checkout_request_line ("checkoutRequestId", "lineIndex", "lineHash", "status", "createdAt", "updatedAt")
           VALUES ($1, $2, $3, $4, NOW(), NOW())
           ON CONFLICT ("checkoutRequestId", "lineIndex") DO NOTHING`,
          [row.id, i, lineHash, CheckoutRequestLineStatus.PENDING],
        );
      }
      await manager.query(
        `UPDATE checkout_request_line SET status = $2, "claimToken" = NULL, "updatedAt" = NOW()
         WHERE "checkoutRequestId" = $1 AND status = $3
           AND "updatedAt" < NOW() - INTERVAL '10 minutes'`,
        [Number(row.id), CheckoutRequestLineStatus.PENDING, CheckoutRequestLineStatus.PROCESSING],
      );
      const lineRows = await lineRepo.find({
        where: { checkoutRequestId: Number(row.id) },
        order: { lineIndex: 'ASC' },
      });
      if (lineRows.length !== dto.items.length || lineRows.some((line, i) => line.lineIndex !== i)) {
        throw new ConflictException('Stored checkout lines do not match this request.');
      }
      return { id: Number(row.id), lines: lineRows };
    });

    return this.runCheckout(dto, user, request);
  }

  private async runCheckout(
    dto: CreateCheckoutDto,
    user: User,
    durable?: { id: number; lines: CheckoutRequestLine[] },
  ) {
    const { items, districtId, wardId, checkoutKey, lipaProofs, ...shared } = dto;
    const place = await this.resolveCheckoutPlace(dto.regionId ?? null, districtId ?? null, wardId ?? null);
    if (place) shared.deliveryAddress = place.label;
    let lines: { item: CreateCheckoutDto['items'][number]; product: any }[];
    let lipa: boolean;
    let proofs: Map<number, { url: string; reference: string | null }>;
    try {
      if (durable) {
        const pendingItems = items.filter((_, index) => durable.lines[index]?.status !== CheckoutRequestLineStatus.CREATED);
        const pendingLines = await this.checkCheckoutItems(pendingItems);
        let pendingCursor = 0;
        lines = await Promise.all(items.map(async (item, index) => {
          if (durable.lines[index]?.status === CheckoutRequestLineStatus.CREATED) {
            return { item, product: await this.productsService.findOne(item.productId) };
          }
          return pendingLines[pendingCursor++];
        }));
      } else {
        lines = await this.checkCheckoutItems(items);
      }
      lipa = marketplacePaymentMode() === 'cod_lipa' && dto.paymentMethod === CheckoutPaymentMethod.LIPA_NAMBA;
      proofs = lipa ? this.checkLipaProofs(lines, lipaProofs) : new Map<number, { url: string; reference: string | null }>();
    } catch (error) {
      if (durable) {
        await this.repo.manager.getRepository(CheckoutRequest).update(durable.id, {
          status: CheckoutRequestStatus.PARTIAL,
        });
      }
      throw error;
    }
    const orders: any[] = [];
    const newlyCreatedOrders: any[] = [];
    let failure: unknown = null;
    for (let index = 0; index < lines.length; index++) {
      const { item, product } = lines[index];
      const durableLine = durable?.lines[index];
      if (durableLine?.status === CheckoutRequestLineStatus.CREATED && durableLine.orderId) {
        const existing = await this.repo.findOne({
          where: { id: durableLine.orderId },
          relations: { buyer: true, seller: true, product: true },
        });
        if (!existing) throw new ConflictException('A completed checkout order is missing.');
        orders.push({ ...existing, invoiceNumber: null, batchInfo: null });
        continue;
      }
      const claimToken = durableLine ? randomBytes(16).toString('hex') : undefined;
      if (durableLine) {
        const claim = await this.repo.manager.getRepository(CheckoutRequestLine).update(
          { id: durableLine.id, status: In([CheckoutRequestLineStatus.PENDING, CheckoutRequestLineStatus.FAILED]) },
          { status: CheckoutRequestLineStatus.PROCESSING, claimToken, orderId: null, errorCode: null },
        );
        if (!claim.affected) {
          failure = new ConflictException('This checkout line is already being processed. Retry shortly.');
          break;
        }
      }
      try {
        const createdOrder = await this.create(
          { ...shared, productId: item.productId, quantity: item.quantity, resaleOfferId: item.resaleOfferId ?? undefined, resaleSource: item.resaleSource ?? undefined } as CreateOrderDto,
          user,
          {
            checkout: true,
            lipaProof: proofs.get(product.seller?.id) ?? null,
            place,
            checkoutRequestLineId: durableLine?.id,
            checkoutRequestClaimToken: claimToken,
          },
        );
        orders.push(createdOrder);
        newlyCreatedOrders.push(createdOrder);
      } catch (err) {
        failure = err;
        if (durableLine) {
          await this.repo.manager.getRepository(CheckoutRequestLine).update(
            { id: durableLine.id, status: CheckoutRequestLineStatus.PROCESSING, claimToken },
            { status: CheckoutRequestLineStatus.FAILED, claimToken: null, orderId: null, errorCode: this.checkoutFailureCode(err) },
          );
        }
        break;
      }
    }
    if (durable) {
      const hasUnfinished = await this.repo.manager.getRepository(CheckoutRequestLine).count({
        where: [
          { checkoutRequestId: durable.id, status: In([CheckoutRequestLineStatus.PENDING, CheckoutRequestLineStatus.PROCESSING]) },
          { checkoutRequestId: durable.id, status: CheckoutRequestLineStatus.FAILED },
        ],
      });
      await this.repo.manager.getRepository(CheckoutRequest).update(durable.id, {
        status: failure || hasUnfinished > 0 ? CheckoutRequestStatus.PARTIAL : CheckoutRequestStatus.COMPLETED,
      });
    }
    const sellerNotices = await this.notifySellersOfDirectCheckout(newlyCreatedOrders, {
      place,
      buyerName: user?.name ?? null,
      buyerPhone: dto.phone?.trim() || null,
      buyerId: user?.id ?? null,
      lipaReferences: new Map([...proofs].map(([sellerId, proof]) => [sellerId, proof.reference])),
    });
    if (lipa && newlyCreatedOrders.length > 0 && dto.phone) {
      const total = newlyCreatedOrders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
      this.smsService
        .sendSms(
          dto.phone,
          `KenteXa: Umethibitisha malipo ya TZS ${Math.round(total).toLocaleString('en-US')} kwa Lipa Namba, oda ${newlyCreatedOrders.map((o) => `#${o.id}`).join(', ')}. Muuzaji ataangalia malipo na kuwasiliana nawe.` +
            (shared.deliveryAddress ? ` Mahali: ${shared.deliveryAddress}` : ''),
        )
        .catch((e) => console.error('Lipa confirmation SMS failed (non-critical):', e?.message));
    }
    if (failure) throw failure;
    return { orders, sellerNotices, place: place?.label ?? null };
  }

  private checkoutFailureCode(error: unknown): string {
    if (error instanceof BadRequestException) return 'checkout_validation_failed';
    if (error instanceof ConflictException) return 'checkout_conflict';
    if (error instanceof NotFoundException) return 'checkout_resource_missing';
    return 'checkout_line_failed';
  }

  // ── POST /orders/checkout/quote: what the buyer will pay, per seller ─────────
  // Same checks and the same prices as createCheckout(), nothing written. The
  // Lipa payment step shows these amounts and each seller's Lipa Namba.
  async quoteCheckout(dto: CreateCheckoutDto, _user: User) {
    const { items, districtId, wardId, checkoutKey, lipaProofs, ...shared } = dto;
    const place = await this.resolveCheckoutPlace(dto.regionId ?? null, districtId ?? null, wardId ?? null);
    if (place) shared.deliveryAddress = place.label;
    const lines = await this.checkCheckoutItems(items);
    const sellers = new Map<number, any>();
    for (const { item, product } of lines) {
      // "Uza tena": the amount asked by Lipa Namba is the reseller's price, exactly as create() charges it.
      const resale = await resaleForOrder((sql, params) => this.repo.manager.query(sql, params),
        item.resaleOfferId, product.id, _user?.id ?? null);
      const price = await this.priceOrder(
        resale ? { ...product, basePrice: resale.resaleUnitPrice } : withSale(product),
        { ...shared, productId: item.productId, quantity: item.quantity } as CreateOrderDto,
        { quote: true, place },
      );
      const sellerId = product.seller?.id ?? 0;
      const group = sellers.get(sellerId) ?? {
        sellerId,
        storeName: product.seller?.storeName ?? product.seller?.name ?? null,
        lipaNamba: price.lipaNamba,
        total: 0,
        items: [],
      };
      group.total += price.totalAmount;
      group.items.push({ productId: product.id, name: product.name, quantity: item.quantity, totalAmount: price.totalAmount });
      sellers.set(sellerId, group);
    }
    const groups = [...sellers.values()];
    return { place: place?.label ?? null, total: groups.reduce((sum, g) => sum + g.total, 0), sellers: groups };
  }

  // The checkout place from the tz place list: region, plus district and ward
  // when picked. A ward outside the district (or district outside the region)
  // is refused, never guessed.
  private async resolveCheckoutPlace(regionId: number | null, districtId: number | null, wardId: number | null): Promise<CheckoutPlace | null> {
    if (!regionId) return null;
    const q = (sql: string, params: any[]) => this.repo.manager.query(sql, params).then((rows: any[]) => rows?.[0] ?? null);
    const region = await q(`SELECT id, name FROM public.tz_region WHERE id = $1`, [regionId]);
    const district = region && districtId
      ? await q(`SELECT id, name FROM public.tz_district WHERE id = $1 AND region_id = $2`, [districtId, region.id])
      : null;
    const ward = district && wardId
      ? await q(`SELECT id, name FROM public.tz_ward WHERE id = $1 AND district_id = $2`, [wardId, district.id])
      : null;
    if (!region || (districtId && !district) || (wardId && !ward)) {
      throw new BadRequestException(DIRECT_PAYMENT_MESSAGES.placeInvalid);
    }
    return {
      regionId: region.id,
      regionName: region.name,
      districtId: district?.id ?? null,
      districtName: district?.name ?? null,
      wardId: ward?.id ?? null,
      wardName: ward?.name ?? null,
      label: [ward?.name, district?.name, region.name].filter(Boolean).join(', '),
    };
  }

  // Stock is checked for the whole cart before anything is created. Sold-out
  // items are named and listed (soldOut: product ids) so the checkout can drop them.
  private async checkCheckoutItems(items: CreateCheckoutDto['items']) {
    const lines: { item: CreateCheckoutDto['items'][number]; product: any }[] = [];
    const wanted = new Map<number, number>();
    for (const item of items) wanted.set(item.productId, (wanted.get(item.productId) ?? 0) + item.quantity);
    const soldOut: { id: number; name: string }[] = [];
    for (const item of items) {
      const product: any = await this.productsService.findOne(item.productId).catch(() => null);
      if (!product || !product.isAvailable || Number(product.stock) <= 0) {
        if (!soldOut.some((s) => s.id === item.productId)) soldOut.push({ id: item.productId, name: product?.name ?? 'Bidhaa' });
        continue;
      }
      lines.push({ item, product });
    }
    if (soldOut.length > 0) {
      throw new BadRequestException({ message: soldOutMessage(soldOut.map((s) => s.name)), soldOut: soldOut.map((s) => s.id) });
    }
    // Kufungwa (owner 2026-11-17): a seller whose Ada ya KenteXa debt reached the lock level takes
    // no new KenteXa checkout order until it pays (kentexa-fee/paid-up-gate.ts).
    const sellerIds = [...new Set(lines.map((l) => Number(l.product.seller?.id)).filter((id) => Number.isFinite(id)))];
    const locked = await lockedAccounts(this.repo.manager, 'seller', sellerIds).catch(() => new Set<number>());
    if (locked.size) throw new BadRequestException({ message: FEE_LOCKED_TEXT.seller, sellerLocked: [...locked] });
    for (const { item, product } of lines) {
      if (Number(product.stock) < (wanted.get(item.productId) ?? 0)) {
        throw new BadRequestException({
          message: shortStockMessage(product.name, Number(product.stock)),
          shortStock: [{ productId: product.id, stock: Number(product.stock) }],
        });
      }
    }
    return lines;
  }

  // One proof per seller in the cart: our own private screenshot (reference from
  // POST /upload/payment-proof), plus an optional payment reference (at most 60 characters).
  private checkLipaProofs(lines: { product: any }[], proofs: CheckoutLipaProofDto[] | undefined) {
    const bySeller = new Map<number, { url: string; reference: string | null }>();
    for (const sellerId of new Set(lines.map((l) => l.product.seller?.id).filter((id) => id != null))) {
      const proof = (proofs ?? []).find((pr) => pr.sellerId === sellerId);
      if (!proof?.proofId) throw new BadRequestException(DIRECT_PAYMENT_MESSAGES.lipaProofRequired);
      if (!LIPA_PROOF_REF.test(proof.proofId)) {
        throw new BadRequestException(DIRECT_PAYMENT_MESSAGES.lipaProofInvalid);
      }
      const reference = String(proof.reference ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
      bySeller.set(sellerId, { url: proof.proofId, reference: reference || null });
    }
    return bySeller;
  }

  // One message per seller: SMS to the seller's phone (skipped and logged when there is none),
  // and the same text as a WhatsApp link for the buyer's confirmation screen when the seller has
  // storeWhatsApp. Never throws: a notice problem must not fail an order that was created.
  private async notifySellersOfDirectCheckout(
    orders: any[],
    ctx: {
      place: CheckoutPlace | null;
      buyerName: string | null;
      buyerPhone: string | null;
      buyerId: number | null;
      lipaReferences?: Map<number, string | null>;
    },
  ): Promise<{ sellerId: number; storeName: string | null; orderIds: number[]; whatsappUrl: string | null; phone: string | null }[]> {
    try {
      const noticeOrders: NoticeOrder[] = orders.map((o) => ({
        id: o.id,
        quantity: Number(o.quantity || 0),
        totalAmount: o.totalAmount,
        deliveryFeeAmount: o.deliveryFeeAmount,
        paymentMethod: o.paymentMethod,
        paymentMode: o.paymentMode,
        productName: o.productNameSnapshot || o.product?.name || 'Bidhaa',
        sellerId: o.seller?.id ?? o.product?.seller?.id ?? null,
      }));
      const groups = groupDirectOrdersBySeller(noticeOrders);
      if (groups.length === 0) return [];
      // "Uza tena": short names of the resellers behind these orders (one query).
      const resellerIds = [...new Set(orders.map((o) => Number(o.resellerUserId)).filter((id) => id > 0))];
      const resellerNames = new Map<number, string>();
      if (resellerIds.length) {
        const rows: any[] = await this.repo.manager
          .query(`SELECT id, name FROM public."user" WHERE id = ANY($1::int[])`, [resellerIds])
          .catch(() => []);
        rows.forEach((r) => resellerNames.set(Number(r.id), shortResellerName(r.name)));
      }
      const place = ctx.place;
      const notices: { sellerId: number; storeName: string | null; orderIds: number[]; whatsappUrl: string | null; phone: string | null }[] = [];
      for (const group of groups) {
        const source = orders.find((o) => (o.seller?.id ?? o.product?.seller?.id) === group.sellerId);
        const seller = source?.seller ?? source?.product?.seller;
        const orderIds = group.orders.map((o) => o.id);
        const token = signSellerCheckoutShortToken(
          { s: group.sellerId, o: orderIds, r: place?.regionId ?? null, d: place?.districtId ?? null, e: sellerCheckoutExpiry() },
          process.env.JWT_SECRET,
        );
        // Name the reseller only when every order in this seller's part came through the same reseller.
        const groupResellers = new Set(
          orders.filter((o) => orderIds.includes(o.id)).map((o) => Number(o.resellerUserId) || 0),
        );
        const resellerLabel = groupResellers.size === 1 && [...groupResellers][0] > 0
          ? resellerNames.get([...groupResellers][0]) ?? null
          : null;
        const text = buildSellerCheckoutMessage({
          orders: group.orders,
          place: place?.label ?? null,
          lipaReference: ctx.lipaReferences?.get(group.sellerId) ?? null,
          buyerName: ctx.buyerName,
          buyerPhone: ctx.buyerPhone,
          link: sellerCheckoutLink(token),
          resellerLabel,
        });
        let smsSent = false;
        if (seller?.phone) {
          smsSent = await this.smsService
            .sendSms(seller.phone, text)
            .catch((e) => { console.error(`Seller checkout SMS failed for orders ${orderIds.join(',')}:`, e?.message); return false; });
        } else {
          console.warn(`Seller checkout notice: seller #${group.sellerId} has no phone; SMS skipped for orders ${orderIds.join(',')}`);
        }
        this.activityEvents.record({
          eventType: 'SELLER_CHECKOUT_NOTICE',
          category: ActivityCategory.COMMERCE,
          actorId: ctx.buyerId,
          actorType: 'buyer',
          relatedUserId: group.sellerId,
          targetType: 'order',
          targetId: orderIds[0],
          metadata: { orderIds, channel: 'sms', smsSent, sellerHasPhone: !!seller?.phone, total: checkoutTotal(group.orders) },
        });
        // The one in-app notice for this seller's part of the checkout.
        await this.inAppNotif
          .orderPlacedById(
            group.sellerId,
            orderIds[0],
            orderIds.map((id) => `KTX-ORD-${id}`).join(', '),
            group.orders.map((o) => o.productName).join(', '),
            source?.commerceProfileId ?? null,
            resellerLabel,
          )
          .catch((e) => console.error(`Seller in-app notice failed for orders ${orderIds.join(',')}:`, e?.message));
        notices.push({
          sellerId: group.sellerId,
          storeName: seller?.storeName ?? seller?.name ?? null,
          orderIds,
          whatsappUrl: whatsappLink(seller?.storeWhatsApp, text),
          phone: seller?.phone ?? null,
        });
      }
      return notices;
    } catch (err: any) {
      console.error('Seller checkout notice failed (orders are created):', err?.message);
      return [];
    }
  }

  // Region / district names from the checkout place list; a district outside the region is ignored.
  private async checkoutPlaceNames(regionId: number | null, districtId: number | null) {
    const region = regionId
      ? (await this.repo.manager.query(`SELECT id, name FROM public.tz_region WHERE id = $1`, [regionId]))[0] ?? null
      : null;
    const district = region && districtId
      ? (await this.repo.manager.query(`SELECT id, name FROM public.tz_district WHERE id = $1 AND region_id = $2`, [districtId, region.id]))[0] ?? null
      : null;
    return {
      regionId: region?.id ?? null,
      regionName: region?.name ?? null,
      districtId: district?.id ?? null,
      districtName: district?.name ?? null,
    };
  }

  // ── Seller checkout link: GET /orders/seller-checkout/:token ─────────────────
  // Login required, plus a valid signed token (7 days) naming the logged-in seller. Same
  // access as getOrderDetail's seller side: the seller, their staff with canViewOrders, or
  // an active admin. Shows only that seller's orders from that checkout.
  async getSellerCheckoutView(token: string, user: User, roleContext?: RoleContext) {
    const payload = verifyAnySellerCheckoutToken(token, process.env.JWT_SECRET);
    if (!payload) throw new NotFoundException('Kiungo hiki si sahihi au muda wake umekwisha.');
    const allowed =
      payload.s === user?.id ||
      roleContext?.roleType === AccountRoleType.ADMIN ||
      (!!user && (await this.sellerScope.isAuthorizedFor(user, payload.s, 'canViewOrders')));
    if (!allowed) throw new ForbiddenException('Agizo hili ni la muuzaji mwingine. Ingia kwa akaunti ya muuzaji.');
    const orders = (await this.repo.find({ where: { id: In(payload.o) } }))
      .filter((o) => o.seller?.id === payload.s)
      .sort((a, b) => a.id - b.id);
    if (orders.length === 0) throw new NotFoundException('Kiungo hiki si sahihi au muda wake umekwisha.');
    const place = await this.checkoutPlaceNames(payload.r, payload.d);
    const first: any = orders[0];
    return {
      orderIds: orders.map((o) => o.id),
      items: orders.map((o: any) => ({
        orderId: o.id,
        trackingNumber: o.trackingNumber ?? null,
        productName: o.productNameSnapshot || o.product?.name || 'Bidhaa',
        quantity: o.quantity,
        totalAmount: Number(o.totalAmount || 0),
        deliveryFeeAmount: Number(o.deliveryFeeAmount || 0),
        status: o.status,
      })),
      total: orders.reduce((sum, o: any) => sum + Number(o.totalAmount || 0), 0),
      paymentMethod: first.paymentMethod,
      regionName: place.regionName,
      districtName: place.districtName,
      deliveryAddress: first.deliveryAddress ?? null,
      // The one place picked at checkout (= deliveryAddress); the only location to show.
      place: first.deliveryAddress ?? null,
      // Private screenshot: a signed link valid for 10 minutes, only after the check above.
      lipaProofUrl: signedLipaProofUrl(first.lipaProofUrl),
      lipaReference: first.lipaReference ?? null,
      buyerName: first.buyer?.name ?? null,
      buyerPhone: first.phone ?? null,
      recipientName: first.recipientName ?? null,
      createdAt: first.createdAt,
      expiresAt: new Date(payload.e * 1000).toISOString(),
    };
  }

  // ── Seller: Upload shipping proof ────────────────────────────────────────────
  async uploadShippingProof(
    orderId: number,
    seller: User,
    data: {
      trackingNumber: string;
      shippingReceiptImage: string;
      shippingProductImage: string;
      courierName?: string;
      shippingNote?: string;
      shippingMethod?: string;
    },
    scope?: SellerScope,
  ) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, product: true, buyer: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    assertResourceInBusinessScope(scope, (order as any).workspaceId ?? order.product?.workspaceId);
    if (order.seller?.id !== seller.id)
      throw new ForbiddenException('Not your order');
    if (![OrderStatus.PAID, OrderStatus.PREPARING].includes(order.status)) {
      throw new BadRequestException('Order must be paid before shipping');
    }
    await this.assertVerifiedPaymentEvidence(order, 'Cannot ship an order without verified payment evidence');

    const chosenMethod =
      data.shippingMethod || order.shippingMethod || 'direct';
    const deliveryFee = Number((order as any).deliveryFeeAmount || 0);
    const platformFee = Number(order.platformFeeAmount || 0);
    const baseAmount = Number((order as any).baseAmount || 0);

    const usedKentexaAgent = chosenMethod === 'agent';
    const sellerAmount = usedKentexaAgent
      ? parseFloat((baseAmount - platformFee).toFixed(2))
      : parseFloat((baseAmount - platformFee + deliveryFee).toFixed(2));

    // trackingNumber is KTX-ORD-{id} set at creation — NEVER overwrite it
    // External references (bus ticket, courier ref) go in dedicated fields
    await this.repo.update(orderId, {
      status: OrderStatus.PREPARING,
      courierName: data.courierName || null,
      externalTrackingRef: data.trackingNumber || null, // store as external ref only
      shipmentProofUrl: data.shippingReceiptImage,
      shippingReceiptImage: data.shippingReceiptImage,
      shippingProductImage: data.shippingProductImage,
      shippingNote: data.shippingNote || null,
      shippingMethod: chosenMethod,
      sellerAmount,
    });

    // Shipping proof uploaded — email only
    await this.notificationsService.shippingProofUploaded(
      { email: order.buyer?.email, name: order.buyer?.name },
      orderId,
      data.trackingNumber,
      data.courierName || chosenMethod,
    );

    // 🔔 In-app + push for the buyer — via the Communication Engine
    // (Phase F). Email above stays untouched; this event previously had
    // zero in-app coverage at all. Uses order.trackingNumber (Kentexa's
    // own, never-overwritten number) rather than data.trackingNumber
    // (the courier's external ref, stored separately) — same tracking
    // number every other phase's context has used.
    try {
      if (order.buyer?.id) {
        await this.communicationEngine.dispatch({
          eventType: 'SHIPPING_PROOF_UPLOADED',
          sourceType: 'order',
          sourceId: orderId,
          recipients: [
            {
              userId: order.buyer.id,
              role: 'buyer',
              actionPage: 'MyOrders',
              actionParam: String(orderId),
            },
          ],
          context: {
            orderId,
            trackingNumber: order.trackingNumber || `Order #${orderId}`,
            courierName: data.courierName || chosenMethod,
          },
        });
      }
    } catch (err: any) {
      console.error(
        `Communication engine dispatch failed for shipping-proof order #${orderId}:`,
        err.message,
      );
    }

    return {
      message: 'Shipping proof uploaded. Mark as shipped when ready.',
      shippingMethod: chosenMethod,
      sellerAmount,
      breakdown: {
        baseAmount,
        deliveryFee: chosenMethod === 'direct' ? deliveryFee : 0,
        platformFee: -platformFee,
        agentDeliveryFee: chosenMethod === 'agent' ? -deliveryFee : 0,
        yourAmount: sellerAmount,
      },
    };
  }

  // ── Seller: Mark as shipped ───────────────────────────────────────────────
  async markShipped(orderId: number, seller: User, scope?: SellerScope) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    assertResourceInBusinessScope(scope, (order as any).workspaceId ?? order.product?.workspaceId);
    if (order.seller?.id !== seller.id)
      throw new ForbiddenException('Not your order');
    if (order.status !== OrderStatus.PREPARING)
      throw new BadRequestException('Upload shipping proof first');

    await this.repo.update(orderId, {
      status: OrderStatus.IN_TRANSIT,
      shippedAt: new Date(),
    });

    // Out for delivery — email only
    await this.notificationsService.outForDelivery(
      { email: order.buyer?.email, name: order.buyer?.name },
      order.trackingNumber || `Order #${orderId}`,
    );

    // 🔔 In-app + push for the buyer — via the Communication Engine
    // (Phase E). Email above stays untouched; this event previously had
    // zero in-app coverage at all (not even a dead method existed).
    try {
      if (order.buyer?.id) {
        await this.communicationEngine.dispatch({
          eventType: 'OUT_FOR_DELIVERY',
          sourceType: 'order',
          sourceId: orderId,
          recipients: [
            {
              userId: order.buyer.id,
              role: 'buyer',
              actionPage: 'MyOrders',
              actionParam: String(orderId),
            },
          ],
          context: {
            orderId,
            trackingNumber: order.trackingNumber || `Order #${orderId}`,
          },
        });
      }
    } catch (err: any) {
      console.error(
        `Communication engine dispatch failed for out-for-delivery order #${orderId}:`,
        err.message,
      );
    }

    return { message: 'Order marked as shipped. Buyer notified.' };
  }

  /**
   * The order an office means, from whatever it typed: the order number
   * (123 / KTX-ORD-123) or the parcel's waybill (KTX 4829 1037 52) -- one
   * number known everywhere, wherever the order came from.
   */
  async resolveOrderRef(raw: string): Promise<number> {
    const waybill = normalizeWaybill(raw);
    if (waybill) {
      const [row] = await this.repo.manager.query(
        `SELECT "orderId" FROM public.parcel WHERE "waybillNumber" = $1 AND "orderId" IS NOT NULL LIMIT 1`, [waybill]);
      if (!row) throw new NotFoundException(`Hakuna oda yenye namba ${formatWaybill(waybill)}`);
      return Number(row.orderId);
    }
    return parseOrderIdParam(raw);
  }

  // ── Seller: Hand to Super Agent ───────────────────────────────────────────
  async sellerHandToSuperAgent(
    orderId: number,
    seller: User,
    data: {
      superAgentCity: string;
      /** The office the seller is taking it to (from the seller's office list). */
      superAgentId?: number;
      notes?: string;
    },
    scope?: SellerScope,
  ) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, product: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    assertResourceInBusinessScope(scope, (order as any).workspaceId ?? order.product?.workspaceId);
    if (order.seller?.id !== seller.id)
      throw new ForbiddenException('Not your order');
    // A pay-on-delivery / Lipa order starts as "preparing": it is handed over too.
    if (order.status !== OrderStatus.PAID && order.status !== OrderStatus.PREPARING)
      throw new BadRequestException('Order must be paid');
    await this.assertVerifiedPaymentEvidence(order, 'Cannot hand off an order without verified payment evidence');

    const officeId = Number(data.superAgentId);
    const result = await this.repo.manager.transaction(async (manager) => {
      await manager.query(
        `UPDATE public."order" SET status = $2, "shippingMethod" = 'agent', "shippingNote" = $3, "updatedAt" = now()
          WHERE id = $1`,
        [orderId, OrderStatus.PREPARING, data.notes || `Handed to Super Agent in ${data.superAgentCity}`],
      );
      // The order's one waybill, now addressed to the office the seller chose: it
      // appears in that office's "coming to this hub" list.
      return ensureOrderParcel(manager, orderId, {
        officeId: Number.isInteger(officeId) && officeId > 0 ? officeId : null, actorUserId: seller.id,
      });
    });
    const waybill = result?.waybillNumber ? formatWaybill(result.waybillNumber) : (order.trackingNumber || `KTX-ORD-${orderId}`);
    if (result?.officeId) await this.tellOfficeOrderIsComing(result.officeId, orderId, order, waybill);

    return {
      message: `Imerekodiwa. Peleka kifurushi ofisini — namba ya mzigo: ${waybill}`,
      orderId,
      status: OrderStatus.PREPARING,
      waybill,
      officeId: result?.officeId ?? null,
    };
  }

  /**
   * One shipment engine (owner 2026-10-25): the seller ships a marketplace order the
   * same way as every other send. The seller form booked an offer and created the
   * Shipment (POST /shipments, requested by `actorUserId`); here the Order goes on it
   * and the same activation starts it. The order's Parcel from checkout joins that
   * Shipment (shipments.service createParcelForConfirmedShipment), so the buyer's
   * waybill does not change. Pay-on-delivery orders with money still to collect stay
   * on the counter path for now: the agent job does not collect marketplace cash yet.
   */
  async shipWithEngine(
    orderId: number, seller: User, actorUserId: number,
    body: { shipmentId: number; confirm?: Record<string, unknown> }, scope?: SellerScope,
  ) {
    if (!this.shipmentActivation) throw new BadRequestException('Huduma hii bado haijawashwa. Jaribu tena baadaye.');
    const order = await this.repo.findOne({ where: { id: orderId }, relations: { seller: true, product: true } });
    if (!order) throw new NotFoundException('Order not found');
    assertResourceInBusinessScope(scope, (order as any).workspaceId ?? order.product?.workspaceId);
    if (order.seller?.id !== seller.id) throw new ForbiddenException('Not your order');
    if (order.status !== OrderStatus.PAID && order.status !== OrderStatus.PREPARING)
      throw new BadRequestException('Order must be paid');
    if ((order as any).product?.productType === 'digital') throw new BadRequestException('Bidhaa ya kidijitali haisafirishwi');
    // Pay on delivery goes through the engine too (owner 2026-11-01): the agent collects the
    // money at the door (pickup-tasks deliver), the destination office at its counter.
    await this.assertVerifiedPaymentEvidence(order, 'Cannot ship an order without verified payment evidence');

    const shipmentId = Number(body?.shipmentId);
    const [s] = await this.repo.manager.query(
      `SELECT id, "requestedByUserId", status::text AS status, "orderId" FROM public.shipment WHERE id = $1`, [shipmentId]);
    if (!s || Number(s.requestedByUserId) !== Number(actorUserId)) throw new NotFoundException('Shipment not found');
    if (s.status !== 'pending' || s.orderId != null) throw new ConflictException('Usafiri huu umeshatumika. Chagua usafiri tena.');
    const [taken] = await this.repo.manager.query(
      `SELECT 1 FROM public.shipment WHERE "orderId" = $1 AND status::text <> 'cancelled' LIMIT 1`, [orderId]);
    if (taken) throw new ConflictException('Oda hii imeshatumwa.');

    await this.repo.manager.query(`UPDATE public.shipment SET "orderId" = $2 WHERE id = $1 AND "orderId" IS NULL`, [shipmentId, orderId]);
    let activated: any;
    try {
      activated = await this.shipmentActivation.confirmAndActivate(actorUserId, shipmentId, body?.confirm || {});
    } catch (e) {
      await this.repo.manager.query(`UPDATE public.shipment SET "orderId" = NULL WHERE id = $1 AND "orderId" = $2`, [shipmentId, orderId]).catch(() => undefined);
      throw e;
    }
    await this.repo.manager.query(
      `UPDATE public."order" SET status = $2, "shippingNote" = $3, "updatedAt" = now() WHERE id = $1 AND status::text IN ('paid', 'preparing')`,
      [orderId, OrderStatus.PREPARING, 'Imetumwa kupitia KenteXa']);
    const parcelId = Number(activated?.parcel?.id);
    const [p] = parcelId ? await this.repo.manager.query(
      `SELECT "trackingNumber", "waybillNumber" FROM public.parcel WHERE id = $1`, [parcelId]) : [];
    const waybill = p?.waybillNumber ? formatWaybill(p.waybillNumber) : (p?.trackingNumber || order.trackingNumber || `KTX-ORD-${orderId}`);
    return {
      orderId, status: OrderStatus.PREPARING, trackingNumber: p?.trackingNumber || waybill, customerNumber: waybill,
      nextAction: activated?.nextAction ?? null,
    };
  }

  // ── The agent of an order (owner 2026-11-01): seller hands over, buyer receives ──
  private async orderForAgentView(orderId: number) {
    if (!this.pickupTasks) throw new BadRequestException('Huduma hii bado haijawashwa. Jaribu tena baadaye.');
    const order = await this.repo.findOne({ where: { id: orderId }, relations: { seller: true, buyer: true, product: true } });
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async assertSellerOf(orderId: number, seller: User, scope?: SellerScope) {
    const order = await this.orderForAgentView(orderId);
    assertResourceInBusinessScope(scope, (order as any).workspaceId ?? order.product?.workspaceId);
    if (order.seller?.id !== seller.id) throw new ForbiddenException('Not your order');
  }

  private async assertBuyerOf(orderId: number, user: User) {
    const order = await this.orderForAgentView(orderId);
    if (!order.buyer?.id || order.buyer.id !== user.id) throw new ForbiddenException('Not your order');
  }

  /** The seller: who is coming for the parcel, and whether a handoff code can be shown. */
  async sellerOrderAgent(orderId: number, seller: User, scope?: SellerScope) {
    await this.assertSellerOf(orderId, seller, scope);
    return this.pickupTasks!.jobForOrder(orderId, 'seller');
  }

  /** The seller's code: given to the agent in person when handing over the parcel. */
  async sellerOrderHandoffCode(orderId: number, seller: User, scope?: SellerScope) {
    await this.assertSellerOf(orderId, seller, scope);
    return this.pickupTasks!.handoffCodeForOrder(orderId);
  }

  /** The buyer: who brings the parcel. */
  async buyerOrderAgent(orderId: number, user: User) {
    await this.assertBuyerOf(orderId, user);
    return this.pickupTasks!.jobForOrder(orderId, 'buyer');
  }

  /** The buyer's receive code, shown in the app: given to the agent when the parcel is received. */
  async buyerOrderReceiveCode(orderId: number, user: User) {
    await this.assertBuyerOf(orderId, user);
    return this.pickupTasks!.receiveCodeForOrder(orderId);
  }

  /** One short SMS to the office the seller is bringing a marketplace order to. */
  private async tellOfficeOrderIsComing(officeId: number, orderId: number, order: Order, waybill: string) {
    try {
      const [office] = await this.repo.manager.query(`SELECT phone FROM public.super_agent WHERE id = $1`, [officeId]);
      const [shop] = await this.repo.manager.query(
        `SELECT COALESCE(NULLIF(btrim(sp."businessName"), ''), NULLIF(btrim(u."storeName"), ''), u.name) AS name
           FROM public."user" u
           LEFT JOIN LATERAL (SELECT x."businessName" FROM public.seller_profile x WHERE x."userId" = u.id
                               ORDER BY x.id ASC LIMIT 1) sp ON true
          WHERE u.id = $1`, [order.seller?.id]);
      if (!office?.phone) return;
      const name = String(shop?.name || 'Muuzaji').replace(/[^A-Za-z0-9 .,'&()\-/]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30);
      await this.smsService.sendSms(office.phone,
        `${name} analeta oda #${orderId} ofisini kwako. Namba ya mzigo: ${waybill}. Ipokee kwenye "Mizigo inayokuja".`);
    } catch (e) {
      console.warn(`Office SMS for order #${orderId} not sent:`, (e as any)?.message);
    }
  }

  // ── Seller: Settle a COD balance the seller collected themselves ──────────
  // The only other place a COD balance ever gets marked collected is
  // SuperAgentsService.updateParcelStatus()'s DELIVERED branch — Super
  // Agent/Admin only, and gated on the calling agent actually being the
  // parcel's assigned origin/destination hub. A same-city/boda seller
  // shipment (createSellerShipment() with transportMethod !== 'super_agent')
  // is created with BOTH Parcel.superAgent and destinationSuperAgent null —
  // no Super Agent is ever involved in that delivery at all, so that path
  // can never settle it, and the Order's codRemainingBalance/
  // codBalanceCollected would otherwise stay stuck forever. This mirrors the
  // same self-reported trust model createSellerShipment()'s own
  // "Manual-order payment confirmation" branch already uses for the upfront
  // portion (a seller_shipment order's sellerAmount is 0 by design — the
  // ZERO FEE RULE — Kentexa never mediates this money either way, so a
  // seller self-reporting collection here is not a new trust gap).
  //
  // Explicitly refuses to touch an order whose parcel DOES have a Super
  // Agent assigned — that delivery's collection must be confirmed by the
  // agent who actually handled it, not self-reported by the seller.
  async sellerCollectCodBalance(orderId: number, seller: User, scope?: SellerScope) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    assertResourceInBusinessScope(scope, (order as any).workspaceId ?? order.product?.workspaceId);
    if (order.seller?.id !== seller.id)
      throw new ForbiddenException('Not your order');
    if (order.paymentMethod !== OrderPaymentMethod.COD)
      throw new BadRequestException('Agizo hili si la Malipo Baada ya Kupokea');
    if (order.codBalanceCollected)
      throw new BadRequestException('Salio tayari limekusanywa');
    const remaining = Number(order.codRemainingBalance || 0);
    if (remaining <= 0)
      throw new BadRequestException('Hakuna salio linalodaiwa kwenye agizo hili');

    // S0: a seller must never be able to turn "deposit unpaid" into "COD paid/collectible" by
    // pressing this button. seller_shipment keeps its existing self-reported trust model (no
    // escrow ever held — ZERO FEE RULE); a real marketplace checkout order additionally requires
    // the required upfront deposit to actually be verified AND the order to have reached a
    // fulfilment stage that could only legitimately be reached after that deposit cleared.
    if (order.source !== OrderSource.SELLER_SHIPMENT) {
      if (![OrderStatus.PREPARING, OrderStatus.READY_PICKUP, OrderStatus.IN_TRANSIT].includes(order.status)) {
        throw new BadRequestException('Agizo hili bado halijaandaliwa kwa ajili ya kukusanya salio');
      }
      await this.assertVerifiedPaymentEvidence(order, 'Hakuna uthibitisho wa malipo ya awali kwenye agizo hili');
    }

    const parcel = await this.parcelRepo.findOne({
      where: { order: { id: orderId } },
      relations: { superAgent: true, destinationSuperAgent: true },
    });
    if (parcel?.superAgent || parcel?.destinationSuperAgent) {
      throw new BadRequestException(
        'Usafirishaji huu unashughulikiwa na ofisi — iombe ithibitishe imepokea malipo, si wewe.',
      );
    }

    // An Agent who has taken the delivery collects the cash at the door with the buyer's code;
    // the seller marking it too would leave the Agent unable to finish the job.
    if (await agentHoldsDelivery(this.repo.manager, orderId)) {
      throw new BadRequestException(
        'Wakala wa KenteXa ndiye anayepeleka mzigo huu na atapokea pesa kwa mteja. Usithibitishe wewe.',
      );
    }

    // Seller's own sale: cash in hand means the buyer has the goods, so the order is completed
    // (it used to stay "preparing"). A marketplace COD order keeps its escrow flow.
    const status = await this.repo.manager.transaction((em) => recordSellerCodReceived(em, orderId));

    this.activityEvents.record({
      eventType: 'COD_BALANCE_COLLECTED',
      category: ActivityCategory.COMMERCE,
      actorType: 'seller',
      actorId: seller.id,
      relatedUserId: order.buyer?.id ?? null,
      targetType: 'order',
      targetId: order.id,
      metadata: { amount: remaining, collectedBy: 'seller_self_reported' },
    });

    return {
      message: `Salio la TZS ${remaining.toLocaleString()} limerekodiwa kama limekusanywa.`,
      orderId,
      codBalanceCollected: true,
      status: status ?? order.status,
    };
  }

  // ── Super Agent: Look up order before receiving ───────────────────────────
  async lookupForAgent(orderId: number) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order) throw new NotFoundException(`Order #${orderId} not found`);
    if (!['paid', 'preparing'].includes(order.status)) {
      throw new BadRequestException(
        `Order status is ${order.status}. Must be paid or preparing.`,
      );
    }

    const addressParts = (order.deliveryAddress || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const guessedCity = addressParts[0] || null;

    return {
      orderId: order.id,
      productName:
        order.product?.name || (order as any).manualProductName || '—',
      recipientName:
        (order as any).recipientName ||
        (order as any).manualBuyerName ||
        order.buyer?.name ||
        '—',
      buyerName: order.buyer?.name || (order as any).manualBuyerName || '—',
      buyerPhone:
        order.phone ||
        order.buyer?.phone ||
        (order as any).manualBuyerPhone ||
        '—',
      deliveryAddress: order.deliveryAddress || '—',
      destinationCity: (order as any).destinationCity || null,
      guessedCity,
      // Payment info — Super Agent must see this clearly
      source: order.source || 'online',
      paymentStatus: order.paymentStatus,
      deliveryFeeAmount: Number((order as any).deliveryFeeAmount || 0),
      shippingFee: Number((order as any).deliveryFeeAmount || 0),
      totalAmount: Number(order.totalAmount || 0),
      // For display clarity
      isOnlinePaid: order.source === 'online' && order.paymentStatus === 'paid',
      isOffline: ['offline', 'offline_intercity', 'seller_shipment'].includes(
        order.source,
      ),
      sellerName: (order.seller as any)?.storeName || order.seller?.name || '—',
      sellerPhone: order.seller?.phone || '—',
      isManualOrder: order.source !== 'online',
      // COD — a third, distinct case from isOnlinePaid/isOffline: nothing
      // (or only a deposit) has been collected from anyone yet, and the
      // agent themselves must collect the remaining balance from the BUYER
      // at delivery, not from the seller now. Without these fields the
      // agent has no way to know this before they get to the
      // mark-as-delivered step.
      paymentMethod: order.paymentMethod || 'online',
      isCod: order.paymentMethod === OrderPaymentMethod.COD,
      // Release F: paid to the seller directly (COD by hand / Lipa Namba); KenteXa collects nothing.
      directPayment: isDirectPaymentOrder(order as any),
      codUpfrontAmount: Number((order as any).codUpfrontAmount || 0),
      codRemainingBalance: Number((order as any).codRemainingBalance || 0),
      codBalanceCollected: !!(order as any).codBalanceCollected,
    };
  }

  // ── Super Agent: Receive parcel & generate tracking ───────────────────────
  async superAgentReceiveOrder(
    orderId: number,
    superAgent: User,
    rawData?: {
      originCity?: string;
      destinationCity?: string;
      weightKg?: number;
      parcelPhoto?: string;
      notes?: string;
      actualShippingFee?: number; // for online orders: the fee the office actually charged
      shippingFeeCollected?: number; // for MANUAL orders: cash collected from seller right now
    },
    roleContext?: RoleContext,
  ) {
    // The "Pokea Agizo la KenteXa" button never actually sent a body at all
    // — every data.* read below threw "Cannot read properties of undefined"
    // the moment a real request hit this method (masked until now by the
    // separate ParseIntPipe bug that 400'd before ever reaching here).
    // Default to {} and fall back to the order's own known city fields so
    // the Super Agent isn't required to retype what Kentexa already knows.
    const data = rawData || {};

    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order) throw new NotFoundException(`Order #${orderId} not found`);
    if (!['paid', 'preparing'].includes(order.status)) {
      throw new BadRequestException(
        `Order status is ${order.status}. Must be paid or preparing.`,
      );
    }
    await this.assertVerifiedPaymentEvidence(order, 'This order does not have verified payment evidence yet');

    const superAgentProfile = await this.superAgentRepo.findOne({
      where: { id: roleContext?.profileId, user: { id: superAgent.id } },
    });
    if (
      !roleContext || roleContext.roleType !== AccountRoleType.SUPER_AGENT ||
      roleContext.userId !== superAgent.id || !superAgentProfile ||
      superAgentProfile.id !== roleContext.profileId ||
      superAgentProfile.status !== SuperAgentStatus.ACTIVE
    ) {
      throw new ForbiddenException('An active Super Agent hub is required to receive this order.');
    }

    const guessedDestinationCity =
      (order as any).destinationCity ||
      (order.deliveryAddress || '').split(',')[0]?.trim() ||
      null;
    const originCity = data.originCity || superAgentProfile?.city || '';
    const destinationCity = data.destinationCity || guessedDestinationCity || '';

    // ── Tracking number: ONE per order, set at creation, NEVER regenerated.
    // Previously this method generated a brand-new KTX-DAR-MZA-XXXXXX number
    // here, which broke the "one order, one tracking number" rule and meant
    // the SMS the buyer already received pointed to a dead/different code.
    const trackingNumber = order.trackingNumber || `KTX-ORD-${order.id}`;

    // SELLER_SHIPMENT orders are just as "manual" as OFFLINE ones — no
    // escrow was ever held, platformFee/sellerAmount are already zero from
    // creation — so they need the same no-reconciliation treatment. This
    // used to only check for 'offline', silently running SELLER_SHIPMENT
    // orders through the escrow-reconciliation branch below (harmless
    // there since deliveryFeeAmount is always 0 for them, but wrong in
    // spirit and confusing in the audit log).
    const isManualOrder =
      order.source === ('offline' as any) ||
      order.source === ('seller_shipment' as any);

    let actualFee = 0;
    let feeDifference = 0;
    let shippingFeeNote: string | null = null;

    if (isManualOrder) {
      // ── MANUAL ORDER: no escrow, no estimate to reconcile against.
      // The fee is simply whatever cash the seller hands the agent right now.
      // It never touches sellerAmount/platformFee — those stay at zero,
      // because KenteXa never held the customer's payment in the first place.
      actualFee = Number(data.shippingFeeCollected || 0);
      shippingFeeNote =
        actualFee > 0
          ? `Mauzo ya nje: TZS ${actualFee.toLocaleString()} ilipokewa taslimu na ofisi wakati wa kupokea kifurushi.`
          : null;
    } else {
      // ── ONLINE ORDER: record the fee the office actually charged. KenteXa never
      // pays shipping and holds no money (owner 2026-10-26), so nothing is
      // "absorbed by KenteXa" and nothing is deducted from the seller here: a
      // difference is only noted for the seller and the office to settle.
      const estimatedFee = Number((order as any).deliveryFeeAmount || 0);
      actualFee = Number(data.actualShippingFee) > 0 ? Number(data.actualShippingFee) : estimatedFee;
      feeDifference = parseFloat((actualFee - estimatedFee).toFixed(2));
      if (feeDifference !== 0) {
        shippingFeeNote =
          `Ada ya usafirishaji iliyotozwa na ofisi: TZS ${actualFee.toLocaleString()} ` +
          `(makadirio yalikuwa TZS ${estimatedFee.toLocaleString()}).`;
      }
    }

    const orderUpdate: any = {
      // Hub intake is not transport movement. Keep the commercial Order in
      // PREPARING while the canonical Parcel records RECEIVED_AT_HUB. Stage
      // 3S run/load/start events own the physical movement truth.
      status: OrderStatus.PREPARING,
      trackingNumber, // re-affirm, never overwrite with a new value
      shippingMethod: 'agent',
      shippingNote:
        data.notes || `Received at ${originCity} Super Agent hub`,
      shippingProductImage: data.parcelPhoto || null,
    };

    if (isManualOrder) {
      orderUpdate.shippingFeeCollected = actualFee;
      orderUpdate.shippingFeeCollectedByAgentId = null; // set below once we have superAgentProfile.id
      orderUpdate.shippingFeeCollectedAt = new Date();
      // sellerAmount / platformFee intentionally left untouched — both remain 0
    } else {
      orderUpdate.actualShippingFee = actualFee;
      orderUpdate.deliveryFeeAmount = actualFee;
      orderUpdate.shippingFeeFlagged = false;
      orderUpdate.shippingFeeNote = shippingFeeNote;
    }

    if (isManualOrder && superAgentProfile) {
      orderUpdate.shippingFeeCollectedByAgentId = superAgentProfile.id;
    }

    // ── Earnings: record what the Super Agent earns on this parcel.
    // IMPORTANT: KenteXa does NOT pay Super Agents — they are independent businesses.
    // For offline/manual orders: the cash was collected directly from the sender.
    // For online orders: the shipping fee is arranged between seller and Super Agent.
    // This field is informational only — for reporting and the Super Agent's own dashboard.
    // KenteXa never releases this money — it flows outside the platform.
    let superAgentEarnings = 0;
    if (superAgentProfile) {
      if (isManualOrder) {
        // Whole cash amount — Super Agent already has it in hand
        superAgentEarnings = actualFee;
        // The hub's cash/handled counters move with the receipt below.
      } else {
        // Online order: commission % of shipping fee — informational only
        // The seller's shipping fee covers this; KenteXa does not pay it out
        const agentCommissionRate = Number(
          (superAgentProfile as any).commissionRate || 0,
        );
        superAgentEarnings = parseFloat(
          ((actualFee * agentCommissionRate) / 100).toFixed(2),
        );
        // Do NOT update superAgent.totalEarnings here — KenteXa doesn't owe this
        // Super Agent earns directly from the shipping fee arrangement with seller
      }
    }

    // Orders created via createSellerShipment()/createOfflineIntercityOrder()
    // already have their own Parcel row (same trackingNumber, unique) from
    // the moment they were created — this used to always try to INSERT a
    // second one, which silently failed on the unique constraint (caught
    // below) and left the parcel's actual superAgent/status untouched, so
    // "receiving" one of those orders here looked like it worked but
    // never actually attached this agent to the real parcel record.
    // Update-if-exists makes this the single, idempotent "attach this
    // agent + mark received" step regardless of which flow created the
    // order.
    let declaredValueForSms: number | null = null;
    await this.repo.manager.transaction(async (manager) => {
      const [currentOrder] = await manager.query(
        `SELECT status FROM public."order" WHERE id = $1 FOR UPDATE`, [orderId],
      );
      if (!currentOrder || ![OrderStatus.PAID, OrderStatus.PREPARING].includes(currentOrder.status)) {
        throw new BadRequestException('Order was already received or moved beyond handoff.');
      }
      await manager.query(`SELECT id FROM public.parcel WHERE "trackingNumber" = $1 FOR UPDATE`, [trackingNumber]);
      const existingParcel = await manager.getRepository(Parcel).findOne({
        where: { trackingNumber },
        relations: { superAgent: true },
      });
      if (existingParcel && ![ParcelStatus.PENDING, ParcelStatus.RECEIVED_AT_HUB].includes(existingParcel.status)) {
        throw new BadRequestException('Parcel was already moved beyond hub intake.');
      }
      // A parcel still waiting for intake goes to the office it is physically brought
      // to, even if the seller named another one (owner 2026-10-24: one waybill
      // wherever it goes). One an office already holds stays with that office.
      if (existingParcel?.superAgent?.id && existingParcel.superAgent.id !== superAgentProfile.id &&
          existingParcel.status !== ParcelStatus.PENDING) {
        throw new ForbiddenException('Parcel belongs to another origin hub.');
      }
      await manager.getRepository(Order).update(orderId, orderUpdate);
      if (isManualOrder && actualFee > 0) {
        await manager.getRepository(SuperAgent).increment({ id: superAgentProfile.id }, 'totalEarnings', actualFee);
        await manager.getRepository(SuperAgent).increment({ id: superAgentProfile.id }, 'totalParcelsHandled', 1);
      }
      // Thamani ya Mzigo — a manual order (offline-intercity/seller-shipment)
      // already has its own real declared value set at creation time (see
      // super-agents.service.ts); preserve it as-is here, never overwrite.
      // A genuine ONLINE order has no Parcel yet at all until this exact
      // moment, so order.baseAmount (basePrice × quantity — goods only,
      // never touched after order creation) is the correct, authoritative
      // source. Deliberately left null for a manual order missing one
      // (shouldn't happen going forward, but a pre-existing historical
      // parcel must not have a value invented for it) rather than falling
      // back to order.baseAmount, which for these order types holds the
      // shipping-fee-collected figure, not a goods value.
      const declaredValue =
        existingParcel?.declaredValue ??
        (isManualOrder ? null : Number(order.baseAmount || 0));
      declaredValueForSms = declaredValue;
      const parcelFields: any = {
        status: ParcelStatus.RECEIVED_AT_HUB,
        superAgent: superAgentProfile || null,
        originCity,
        destinationCity,
        weightKg: data.weightKg || existingParcel?.weightKg || null,
        actualShippingFee: actualFee,
        superAgentEarnings,
        parcelPhoto: data.parcelPhoto || existingParcel?.parcelPhoto || null,
        handoverTime: new Date(),
        notes: data.notes || existingParcel?.notes || null,
        declaredValue,
        declaredValueCurrency: existingParcel?.declaredValueCurrency || 'TZS',
      };
      let savedParcel: Parcel;
      if (existingParcel) {
        await manager.getRepository(Parcel).update(existingParcel.id, parcelFields);
        savedParcel = existingParcel;
      } else {
        savedParcel = (await manager.getRepository(Parcel).save(
          manager.getRepository(Parcel).create({
            trackingNumber, // same number as the order — never a fresh one
            order: order,
            seller: order.seller,
            buyer: order.buyer,
            deliveryAddress: order.deliveryAddress,
            buyerPhone: order.phone || order.buyer?.phone || null,
            recipientName: order.recipientName || order.buyer?.name || null,
            estimatedShippingFee: isManualOrder
              ? null
              : Number((order as any).deliveryFeeAmount || 0),
            shippingMargin: isManualOrder
              ? null
              : parseFloat(
                  (
                    Number((order as any).deliveryFeeAmount || 0) - actualFee
                  ).toFixed(2),
                ),
            ...parcelFields,
          } as any),
        )) as unknown as Parcel;
      }
      // A parcel that already arrived via offline counter registration was
      // received at creation; do not invent a second physical handoff here.
      if (existingParcel?.status !== ParcelStatus.RECEIVED_AT_HUB) {
        await manager.getRepository(ParcelCustodyEvent).insert({
          parcelId: savedParcel.id,
          eventKind: 'origin_hub_received',
          operationKey: `origin-hub-received:${superAgentProfile.id}`,
          fromCustodianType: null,
          fromCustodianId: null,
          toCustodianType: 'super_agent',
          toCustodianId: superAgentProfile.id,
          actorSource: 'account_role',
          actorUserId: superAgent.id,
          actorAccountRoleId: roleContext.accountRoleId,
          actorRoleType: roleContext.roleType,
          actorWorkspaceId: roleContext.workspaceId ?? null,
          actorProviderId: null,
          hubId: superAgentProfile.id,
          assignmentId: null,
          evidenceRef: null,
        });
        await manager.getRepository(ParcelTracking).insert({
          parcel: savedParcel,
          status: ParcelStatus.RECEIVED_AT_HUB,
          city: originCity,
          note: `Imepokewa na ${superAgentProfile.businessName}`,
          updatedBy: superAgentProfile.businessName,
          handlerType: 'super_agent',
          handlerPhone: superAgentProfile.phone || null,
          handlerLocation: superAgentProfile.address || originCity,
        });
      }
      // Gate 3: an Order's parcel uses the same logistics lifecycle as any
      // other and keeps its commerce context (shipment."orderId"). No-op for
      // a parcel that already has its Shipment (e.g. a desk walk-in).
      await linkIntakeShipmentWithin(manager, {
        parcelId: savedParcel.id, channel: 'order', actorUserId: superAgent.id,
      }, (error) => console.warn('Order Shipment link failed:', (error as any)?.message));
    });


    // Parcel dispatched (in transit) — email only
    await this.notificationsService.parcelDispatched(
      { email: order.buyer?.email, name: order.buyer?.name },
      trackingNumber,
      originCity,
      destinationCity,
    ).catch((err) => console.warn('Post-commit parcel email failed:', err?.message));

    // 🔔 In-app + push for the buyer — via the Communication Engine
    // (Phase F). Email above stays untouched.
    try {
      if (order.buyer?.id) {
        await this.communicationEngine.dispatch({
          eventType: 'PARCEL_DISPATCHED',
          sourceType: 'order',
          sourceId: order.id,
          recipients: [
            {
              userId: order.buyer.id,
              role: 'buyer',
              actionPage: 'MyOrders',
              actionParam: String(order.id),
            },
          ],
          context: { orderId: order.id, trackingNumber, originCity, destinationCity },
        });
      }
    } catch (err: any) {
      console.error(
        `Communication engine dispatch failed for parcel-dispatched order #${orderId}:`,
        err.message,
      );
    }

    // ── SMS: buyer + seller, declared goods value ──────────────────────────
    // Only for genuine online orders — a manual order (offline-intercity /
    // seller-shipment) already sent its own "received" SMS with the
    // declared value at CREATION time (super-agents.service.ts), and this
    // method runs in the same moment for those, so sending a second one
    // here would just be a duplicate at extra cost. Skipped entirely if no
    // real declared value exists yet (never sends "TZS 0"/"TZS null").
    if (!isManualOrder && declaredValueForSms && Number(declaredValueForSms) > 0) {
      const agentBrand = superAgentProfile?.businessName || 'KenteXa Network';
      const valueLabel = `TZS ${Number(declaredValueForSms).toLocaleString()}`;
      const trackUrl = `${FRONTEND_URL}/?track=${trackingNumber}`;
      const buyerPhone = order.buyer?.phone || order.phone;
      if (buyerPhone) {
        this.smsService
          .sendSms(
            buyerPhone,
            `${agentBrand}\n\n` +
              `Mzigo wako ${trackingNumber} wenye thamani ya ${valueLabel} umepokelewa na Super Agent. ` +
              `Unaendelea na hatua za usafirishaji.\n\n` +
              `Fuatilia: ${trackUrl}\n\n` +
              `Verified by Kentexa`,
          )
          .catch((e) => console.warn('Buyer received SMS failed:', e?.message));
      }
      const sellerPhone = order.seller?.phone;
      if (sellerPhone) {
        this.smsService
          .sendSms(
            sellerPhone,
            `${agentBrand}\n\n` +
              `Mzigo ${trackingNumber} wenye thamani ya ${valueLabel} umepokelewa na Super Agent na unaendelea kusafirishwa.\n\n` +
              `Verified by Kentexa`,
          )
          .catch((e) => console.warn('Seller received SMS failed:', e?.message));
      }
    }

    return {
      message: isManualOrder
        ? `Kifurushi kimepokewa! TZS ${actualFee.toLocaleString()} taslimu imerekodiwa kama mapato yako.`
        : `Parcel received! Tracking number confirmed.`,
      trackingNumber,
      orderId,
      status: OrderStatus.PREPARING,
      parcelStatus: ParcelStatus.RECEIVED_AT_HUB,
      originCity,
      destinationCity,
      buyerPhone: order.buyer?.phone || order.phone,
      buyerName: order.buyer?.name || '—',
      recipientName: order.recipientName || order.buyer?.name || '—',
      productName: order.product?.name || '—',
      isManualOrder,
      shippingFeeCollected: isManualOrder ? actualFee : null,
      estimatedShippingFee: isManualOrder
        ? null
        : Number((order as any).deliveryFeeAmount || 0),
      actualShippingFee: isManualOrder ? null : actualFee,
      feeDifference: isManualOrder ? null : feeDifference,
      // KenteXa no longer adjusts the seller's amount for shipping (it never pays shipping).
      sellerAmountAdjustment: isManualOrder ? null : 0,
      shippingFeeFlagged: false,
      shippingFeeNote,
      newSellerAmount: isManualOrder ? 0 : Number(order.sellerAmount || 0),
    };
  }

  // ── Agent: Mark received ──────────────────────────────────────────────────
  async agentMarkReceived(orderId: number, agent: User, note?: string) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { buyer: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (
      ![OrderStatus.IN_TRANSIT, OrderStatus.PREPARING].includes(order.status)
    ) {
      throw new BadRequestException('Order not in transit');
    }

    await this.repo.update(orderId, {
      status: OrderStatus.READY_PICKUP,
      agentReceivedAt: new Date(),
      agentNote: note || null,
      agentId: String(agent.id),
    });

    // Award reputation to agent for on-time delivery
    try {
      const agentUser = await this.userRepo?.findOne?.({
        where: { id: agent.id },
      });
      if (agentUser) {
        await this.reputationService.award(
          agentUser.id,
          ReputationEventType.DELIVERY_ON_TIME,
          { sourceEntityType: 'order', sourceEntityId: orderId },
        );
      }
    } catch {
      /* non-critical */
    }

    // SMS (mandatory, 3rd allowed event) + Email — goods ready for pickup
    await this.notificationsService.delivered(
      {
        email: order.buyer?.email,
        phone: order.buyer?.phone,
        name: order.buyer?.name,
      },
      orderId,
      order.trackingNumber || `Order #${orderId}`,
    );

    // 🔔 In-app + push for the buyer — via the Communication Engine
    // (Phase D). SMS/email above stays untouched; this event previously
    // had zero in-app coverage at all (not even a dead method existed).
    try {
      if (order.buyer?.id) {
        await this.communicationEngine.dispatch({
          eventType: 'ORDER_DELIVERED',
          sourceType: 'order',
          sourceId: orderId,
          recipients: [
            {
              userId: order.buyer.id,
              role: 'buyer',
              actionPage: 'MyOrders',
              actionParam: String(orderId),
            },
          ],
          context: {
            orderId,
            trackingNumber: order.trackingNumber || `Order #${orderId}`,
          },
        });
      }
    } catch (err: any) {
      console.error(
        `Communication engine dispatch failed for delivered order #${orderId}:`,
        err.message,
      );
    }

    return { message: 'Agent received confirmed. Buyer notified to collect.' };
  }

  // ── Buyer: Confirm receipt ────────────────────────────────────────────────
  /** Order completion cannot assert recipient custody while a verified hub/Agent still holds the Parcel. */
  private async assertLinkedParcelCustodyAllowsOrderCompletion(order: Order, manager: EntityManager): Promise<void> {
    if (!order.trackingNumber) return;
    // OrderReleaseService already locks Order before this callback. Manual
    // token confirmation takes the same lock before calling here.
    const [row] = await manager.query(`SELECT id,status,"orderId","buyerRequestedDelivery" FROM public.parcel
      WHERE "trackingNumber"=$1 FOR UPDATE`, [order.trackingNumber]);
    if (!row) return;
    if (row.orderId !== order.id) {
      throw new ConflictException('Tracking number does not belong to this Order');
    }
    const [latest] = await manager.query(`SELECT "eventKind","toCustodianType" FROM public.parcel_custody_event
      WHERE "parcelId"=$1 ORDER BY "recordedAt" DESC,id DESC LIMIT 1`, [row.id]);
    if (!latest) {
      // A recipient-selected last-mile job cannot be completed merely by
      // confirming the Order while the Agent has not yet recorded custody.
      if (row.buyerRequestedDelivery === true || [ParcelStatus.ARRIVED_AT_HUB,
          ParcelStatus.AWAITING_BUYER, ParcelStatus.OUT_FOR_DELIVERY].includes(row.status)) {
        throw new ConflictException('Physical recipient handover is not verified');
      }
      return; // Other historical Parcels without custody evidence keep the legacy buyer flow.
    }
    if (latest.toCustodianType !== 'recipient_contact' ||
        !['recipient_self_pickup', 'recipient_agent_delivery'].includes(latest.eventKind) ||
        ![ParcelStatus.SELF_PICKUP, ParcelStatus.DELIVERED].includes(row.status)) {
      throw new ConflictException('Physical recipient handover is not verified');
    }
  }

  private async assertConfirmationTokenCurrent(orderId: number, token: string, manager: EntityManager): Promise<void> {
    // OrderReleaseService already holds this Order row lock. Its companion
    // update clears the token, so validation must run before seller routing.
    const [row] = await manager.query(`SELECT "confirmationToken","confirmationTokenExpiry",status
      FROM public."order" WHERE id=$1`, [orderId]);
    if (!row || row.confirmationToken !== token || row.status === OrderStatus.COMPLETED ||
        (row.confirmationTokenExpiry && new Date(row.confirmationTokenExpiry).getTime() <= Date.now())) {
      throw new ConflictException('Order confirmation link changed or expired');
    }
  }

  async buyerConfirm(orderId: number, buyer: User) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { buyer: true, seller: true, product: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!order.buyer || order.buyer.id !== buyer.id)
      throw new ForbiddenException('Not your order');
    if (
      ![
        OrderStatus.DELIVERED,
        OrderStatus.READY_PICKUP,
        OrderStatus.IN_TRANSIT,
      ].includes(order.status)
    ) {
      throw new BadRequestException('Order not yet delivered');
    }

    // I2G: the ONE canonical release operation (guard -> seller-proceeds routing -> release state,
    // atomically). A BLOCKED/unresolvable order stays unreleased and the buyer's confirmation is
    // refused with a stable code; nothing is credited.
    await this.orderRelease.releaseSellerProceeds({
      orderId,
      source: 'ESCROW_RELEASE',
      completeInTransaction: manager => this.assertLinkedParcelCustodyAllowsOrderCompletion(order, manager),
      orderUpdate: {
        status: OrderStatus.COMPLETED,
        buyerConfirmedAt: new Date(),
        deliveredAt: new Date(),
        completedAt: new Date(),
      },
    });
    await this.markClassifiedSoldIfLinked(orderId);
    const completedSellerProfile = order.seller
      ? await this.commerceProfiles
          .findForUserByType(order.seller.id, CommerceProfileType.BUSINESS)
          .catch(() => null)
      : null;
    this.activityEvents.record({
      eventType: 'ORDER_COMPLETED',
      category: ActivityCategory.COMMERCE,
      actorId: buyer.id,
      actorType: 'buyer',
      businessId: completedSellerProfile?.id ?? null,
      relatedUserId: order.seller?.id ?? null,
      targetType: 'order',
      targetId: order.id,
      metadata: { totalAmount: order.totalAmount },
    });

    // Order completed — email only (3rd SMS slot already used at "delivered" stage)
    // Award reputation — order completed
    try {
      const ord = await this.repo.findOne({
        where: { id: orderId },
        relations: { buyer: true, seller: true },
      });
      if (ord?.buyer?.id)
        await this.reputationService.award(
          ord.buyer.id,
          ReputationEventType.ORDER_COMPLETED,
          { sourceEntityType: 'order', sourceEntityId: orderId },
        );
      if (ord?.seller?.id)
        // Seller's trust for completing this sale belongs to the specific
        // profile that made it, not the account overall (profile-
        // architecture-audit-2026-08) — buyer side stays account-level,
        // since buying isn't a profile-scoped act the way selling is.
        await this.reputationService.award(
          ord.seller.id,
          ReputationEventType.ORDER_COMPLETED,
          {
            sourceEntityType: 'order',
            sourceEntityId: orderId,
            commerceProfileId: (ord as any).commerceProfileId ?? null,
          },
        );
    } catch {
      /* non-critical */
    }

    if (order.seller?.id) {
      // (seller proceeds were routed atomically with the release above)
      // This path never collects a rating (buyer just confirms receipt),
      // so this only increments completedOrders — but it must still run
      // here, since this is a real order completion that confirmViaToken
      // never sees.
      await this.updateSellerCompletionStats(order.seller.id).catch(() => {});
    }

    await this.notificationsService.orderCompleted(
      { email: order.seller?.email, name: order.seller?.name },
      { email: order.buyer?.email, name: order.buyer?.name },
      orderId,
      Number(order.sellerAmount || 0),
    );

    // 🔔 In-app + push — via the Communication Engine (Phase B). Same
    // posture as Phase A's ORDER_PAID addition: the SMS/email call above
    // stays untouched, this is purely the previously-missing in-app leg.
    try {
      const recipients = [
        order.buyer
          ? {
              userId: order.buyer.id,
              role: 'buyer',
              actionPage: 'MyOrders',
              actionParam: String(order.id),
            }
          : null,
        order.seller
          ? {
              userId: order.seller.id,
              role: 'seller',
              actionPage: 'SellerOrders',
              actionParam: String(order.id),
            }
          : null,
      ].filter((r): r is NonNullable<typeof r> => r !== null);

      await this.communicationEngine.dispatch({
        eventType: 'ORDER_COMPLETED',
        sourceType: 'order',
        sourceId: order.id,
        recipients,
        context: {
          orderId: order.id,
          productName: order.product?.name || 'Product',
          sellerAmount: Number(order.sellerAmount || 0),
        },
      });
    } catch (err: any) {
      console.error(
        `Communication engine dispatch failed for completed order #${orderId}:`,
        err.message,
      );
    }

    // 📈 Social proof — increment product's sales count
    if (order.product?.id) {
      await this.productsService.incrementSalesCount(order.product.id);
    }

    await this.syncParcelDeliveredForOrder(order);

    return {
      // Release F: a direct-payment order was paid to the seller directly; KenteXa releases nothing.
      message: isDirectPaymentOrder(order as any)
        ? 'Imethibitishwa. Asante kwa kununua kupitia KenteXa.'
        : 'Confirmed! Payment will be released to seller within 24 hours.',
    };
  }

  // Marks the linked Parcel (found by Order.trackingNumber) DELIVERED, logs
  // a ParcelTracking entry, and credits the local agent's last-mile
  // commission — the real work behind "buyer confirmed receipt." Used to
  // live only inside buyerConfirm(), so a buyer confirming via the public
  // token link (confirmViaToken — the WhatsApp/SMS "confirmation link")
  // completed the Order but left the Parcel/tracking-page status stuck on
  // whatever it was before (e.g. "in transit") and never credited the
  // agent's commission. Extracted so every order-completion path that can
  // mark a real delivery calls the same sync. Best-effort: never throws,
  // since a tracking-sync failure shouldn't block order completion.
  private async syncParcelDeliveredForOrder(order: Order): Promise<void> {
    if (!order.trackingNumber) return;
    try {
      const parcel = await this.parcelRepo.findOne({
        where: { trackingNumber: order.trackingNumber },
      });
      if (!parcel) return;
      const transitioned = await this.repo.manager.transaction(async manager => {
        await manager.query('SELECT id FROM public.parcel WHERE id=$1 FOR UPDATE', [parcel.id]);
        const current = await manager.getRepository(Parcel).findOne({ where: { id: parcel.id } });
        if (!current || current.status === ParcelStatus.DELIVERED ||
            current.status === ParcelStatus.SELF_PICKUP || current.order?.id !== order.id) return false;
        const latest = await manager.getRepository(ParcelCustodyEvent).findOne({
          where: { parcelId: current.id }, order: { recordedAt: 'DESC', id: 'DESC' },
        });
        // Physical custody is owned by the hub/Agent handover, never by this
        // best-effort Order projection. Serialize with its Parcel row lock.
        if (latest || current.buyerRequestedDelivery === true ||
            [ParcelStatus.ARRIVED_AT_HUB, ParcelStatus.AWAITING_BUYER,
              ParcelStatus.OUT_FOR_DELIVERY].includes(current.status)) return false;
        await manager.getRepository(Parcel).update(current.id, {
          status: ParcelStatus.DELIVERED, deliveredTime: new Date(), buyerConfirmed: true,
        });
        await manager.getRepository(ParcelTracking).insert({
          parcel: current, status: ParcelStatus.DELIVERED, city: current.destinationCity,
          note: 'Buyer confirmed receipt on order page (legacy Parcel without custody history)',
          updatedBy: 'Buyer',
        });
        return true;
      });
      if (!transitioned) return;

      // This path bypasses SuperAgentsService.addTrackingEvent() (writes
      // straight to parcelTrackingRepo above), so Phase 3's PARCEL_DELIVERED
      // event would otherwise never fire when a buyer confirms receipt
      // themselves on the order page — only on Super-Agent-driven status
      // changes. Same resolution pattern the existing ORDER_COMPLETED
      // emission in this file already uses.
      const deliverySellerProfile = order.seller
        ? await this.commerceProfiles
            .findForUserByType(order.seller.id, CommerceProfileType.BUSINESS)
            .catch(() => null)
        : null;
      this.activityEvents.record({
        eventType: 'PARCEL_DELIVERED',
        category: ActivityCategory.LOGISTICS,
        actorType: 'buyer',
        businessId: deliverySellerProfile?.id ?? null,
        relatedUserId: order.seller?.id ?? null,
        targetType: 'parcel',
        targetId: parcel.id,
        metadata: { trackingNumber: parcel.trackingNumber, source: 'buyer_confirmed' },
      });

      if (!parcel.localAgentId) return;
      const localAgent = await this.agentRepo.findOne({
        where: { user: { id: Number(parcel.localAgentId) } },
      });
      if (!localAgent) return;

      const alreadyCredited = await this.agentTransactionRepo.findOne({
        where: {
          transactionReference: order.trackingNumber,
          paymentMethod: 'last_mile_delivery',
        },
      });
      if (alreadyCredited) return;

      const platformFee = Number(order.platformFeeAmount || 0);
      if (platformFee <= 0) return;
      const commissionRate = Number(localAgent.commissionRate ?? 2.5);
      const commission = parseFloat(
        ((platformFee * commissionRate) / 100).toFixed(2),
      );
      if (commission <= 0) return;

      await this.agentTransactionRepo.save(
        this.agentTransactionRepo.create({
          agent: localAgent,
          invoiceAmount: platformFee,
          commissionRate,
          commissionAmount: commission,
          transactionReference: order.trackingNumber,
          paymentMethod: 'last_mile_delivery',
          status: AgentTransactionStatus.CONFIRMED,
        } as any),
      );
      const commissionAgentProfile = await this.commerceProfiles
        .findForUserByType(localAgent.user.id, CommerceProfileType.AGENT)
        .catch(() => null);
      this.activityEvents.record({
        eventType: 'COMMISSION_EARNED',
        category: ActivityCategory.AGENT,
        businessId: commissionAgentProfile?.id ?? null,
        relatedUserId: localAgent.user.id,
        targetType: 'agent_transaction',
        metadata: { commissionAmount: commission, source: 'last_mile_delivery' },
      });
      localAgent.totalEarnings = Number(localAgent.totalEarnings || 0) + commission;
      localAgent.totalTransactions = Number(localAgent.totalTransactions || 0) + 1;
      localAgent.totalDeliveriesCompleted =
        Number(localAgent.totalDeliveriesCompleted || 0) + 1;
      localAgent.totalEarningsDeliveries =
        Number(localAgent.totalEarningsDeliveries || 0) + commission;
      await this.agentRepo.save(localAgent);
    } catch (err) {
      console.error('Failed to sync parcel status on order completion:', err.message);
    }
  }

  // ── Generate confirmation token & send WhatsApp to buyer ─────────────────
  // Works for ALL order types: online, offline, manual, invoice, walk-in
  // No buyer login required — token link is enough

  async generateConfirmationLink(
    orderId: number,
    seller: User,
    roleContext?: RoleContext,
  ): Promise<{
    confirmationUrl: string;
    buyerPhone: string | null;
  }> {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order) throw new NotFoundException('Order not found');

    // Allow seller OR admin OR an authorized team member to generate. Admin
    // authority comes from the CURRENTLY ACTIVE RoleContext, never the
    // legacy User.role field.
    const isSeller =
      (order.seller as any)?.id === seller.id ||
      (order as any).createdByUserId === seller.id;
    const isAdmin = roleContext?.roleType === AccountRoleType.ADMIN;
    const isAuthorizedStaff =
      !isSeller &&
      !isAdmin &&
      (order.seller as any)?.id &&
      (await this.sellerScope.isAuthorizedFor(
        seller,
        (order.seller as any).id,
        'canCreateOrders',
      ));

    // The Super Agent actually handling this order's parcel (received it at
    // a hub, or is holding it as the destination hub) is often the one
    // physically handing the package to the buyer — not the original
    // seller — so they need to be able to send the same confirmation link.
    // SuperAgentDashboard.js already has this button; it was 403ing because
    // this check never recognized Super Agents at all.
    let isHandlingSuperAgent = false;
    if (!isSeller && !isAdmin && !isAuthorizedStaff && order.trackingNumber) {
      const parcel = await this.parcelRepo.findOne({
        where: { trackingNumber: order.trackingNumber },
        relations: { superAgent: true, destinationSuperAgent: true },
      });
      if (parcel) {
        const callerSuperAgent = await this.superAgentRepo.findOne({
          where: { user: { id: seller.id } },
        });
        if (callerSuperAgent) {
          isHandlingSuperAgent =
            parcel.superAgent?.id === callerSuperAgent.id ||
            parcel.destinationSuperAgent?.id === callerSuperAgent.id;
        }
      }
    }

    if (!isSeller && !isAdmin && !isAuthorizedStaff && !isHandlingSuperAgent)
      throw new ForbiddenException('Not your order');

    // Generate secure random token (24 chars)
    const token = randomBytes(18).toString('hex'); // 36-char hex
    const expiry = new Date();
    expiry.setDate(expiry.getDate() + 7); // expires in 7 days

    await this.repo.update(orderId, {
      confirmationToken: token,
      confirmationTokenExpiry: expiry,
      status: OrderStatus.DELIVERED,
      deliveredAt: new Date(),
    });

    const baseUrl = FRONTEND_URL;
    const confirmationUrl = `${baseUrl}/?confirm=${order.trackingNumber || orderId}&token=${token}`;

    // Send WhatsApp to buyer
    const buyerPhone =
      order.buyer?.phone ||
      (order as any).manualBuyerPhone ||
      (order as any).phone ||
      (order as any).recipientPhone ||
      null;
    const buyerName =
      order.buyer?.name ||
      (order as any).manualBuyerName ||
      (order as any).recipientName ||
      'Mteja';
    const productName =
      order.product?.name ||
      (order as any).manualProductName ||
      (order as any).description ||
      'bidhaa yako';
    const storeName =
      (order.seller as any)?.storeName ||
      (order.seller as any)?.businessName ||
      seller.name;

    if (buyerPhone) {
      const msg = [
        `Habari ${buyerName}! 🎉`,
        ``,
        `*${storeName}* anasema bidhaa yako imefika.`,
        ``,
        `📦 *${productName}*`,
        ``,
        `Je, umepokea bidhaa yako?`,
        `Bonyeza hapa kuthibitisha — inachukua sekunde moja:`,
        confirmationUrl,
        ``,
        `⚠️ Kama hujapokea au kuna tatizo, bonyeza pia kiungo hicho ili kuripoti.`,
        ``,
        `Asante kwa kutumia KenteXa! 🙏`,
      ].join('\n');

      try {
        await this.smsService.sendSms(buyerPhone, msg);
      } catch (e) {
        // Non-fatal — link still generated
        console.error('WhatsApp send failed:', e.message);
      }
    }

    return { confirmationUrl, buyerPhone };
  }

  // ── Validate token (public — no auth needed) ─────────────────────────────

  async getOrderByConfirmationToken(token: string) {
    const order = await this.repo.findOne({
      where: { confirmationToken: token },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order)
      throw new NotFoundException('Kiungo hakipatikani au kimekwisha muda');

    const expiry = (order as any).confirmationTokenExpiry;
    if (expiry && new Date() > new Date(expiry)) {
      throw new BadRequestException(
        'Kiungo kimekwisha muda. Omba muuzaji akutumie kipya.',
      );
    }
    if (order.status === OrderStatus.COMPLETED) {
      return {
        alreadyConfirmed: true,
        orderId: order.id,
        productName:
          order.product?.name || (order as any).manualProductName || 'Bidhaa',
        storeName:
          (order.seller as any)?.storeName ||
          (order.seller as any)?.businessName ||
          'Muuzaji',
        rating: (order as any).buyerRating,
        review: (order as any).buyerReview,
      };
    }

    return {
      alreadyConfirmed: false,
      orderId: order.id,
      productId: order.product?.id || null,
      trackingNumber: order.trackingNumber,
      productName:
        order.product?.name || (order as any).manualProductName || 'Bidhaa',
      description: (order as any).description,
      storeName:
        (order.seller as any)?.storeName ||
        (order.seller as any)?.businessName ||
        'Muuzaji',
      sellerPhone:
        order.seller?.phone || (order.seller as any)?.user?.phone || null,
      deliveredAt: (order as any).deliveredAt,
      source: (order as any).source,
      ...(await this.getReviewableShippingParties(order.id)),
    };
  }

  // Only surfaces a Super Agent / Transport Provider rating prompt when a
  // real one is linked to this order — resolved from Parcel/
  // TransportAssignment, never guessed from free-text bus/courier fields.
  private async getReviewableShippingParties(orderId: number): Promise<{
    superAgent: { id: number; businessName: string } | null;
    transportProvider: { id: number; name: string } | null;
  }> {
    const { superAgent, transportProvider } =
      await this.resolveShippingParties(orderId);
    return {
      superAgent: superAgent
        ? { id: superAgent.id, businessName: (superAgent as any).businessName }
        : null,
      transportProvider: transportProvider
        ? { id: transportProvider.id, name: transportProvider.name }
        : null,
    };
  }

  // Shared by every order-completion path (confirmViaToken, buyerConfirm,
  // autoConfirmDeliveredOrders, resolveDispute-favoring-seller) — an order
  // completing "silently" through any path other than confirmViaToken used
  // to leave User.completedOrders/rating/reviewsCount stale, since this
  // update used to live only inside confirmViaToken itself. Recomputes
  // rating/reviewsCount from real Order.buyerRating values (never
  // recalculated from a stale running average) and always increments
  // completedOrders, rating math or not.
  private async updateSellerCompletionStats(
    sellerId: number,
    rating?: number | null,
  ): Promise<void> {
    if (rating) {
      try {
        const ratingResult = await this.repo
          .createQueryBuilder('o')
          .select('AVG(o.buyerRating)', 'avg')
          .addSelect('COUNT(o.buyerRating)', 'count')
          .where('o.seller.id = :sid', { sid: sellerId })
          .andWhere('o.buyerRating IS NOT NULL')
          .getRawOne();

        if (ratingResult) {
          const avg = parseFloat(ratingResult.avg || '0');
          const count = parseInt(ratingResult.count || '0');
          await this.userRepo.update(sellerId, {
            rating: parseFloat(avg.toFixed(1)),
            reviewsCount: count,
            completedOrders: () => '"completedOrders" + 1',
          });
        }
      } catch (e) {
        console.error('Seller rating update failed:', e.message);
      }
    } else {
      await this.userRepo
        .update(sellerId, {
          completedOrders: () => '"completedOrders" + 1',
        } as any)
        .catch(() => {});
    }
  }

  // Resolves the Super Agent (hub) and Transport Provider that actually
  // handled this order's delivery, if any — used both to decide which extra
  // rating sections to show the buyer, and (in confirmViaToken) to know who
  // to attribute a rating to. Always resolved server-side from the real
  // Parcel/TransportAssignment links, never from client input.
  private async resolveShippingParties(orderId: number): Promise<{
    superAgent: SuperAgent | null;
    transportProvider: TransportProvider | null;
  }> {
    const parcel = await this.parcelRepo.findOne({
      where: { order: { id: orderId } },
      relations: { superAgent: true, destinationSuperAgent: true },
    });
    if (!parcel) return { superAgent: null, transportProvider: null };

    const superAgent = parcel.destinationSuperAgent || parcel.superAgent || null;

    const assignment = await this.transportAssignmentRepo.findOne({
      where: [
        { parcelRefId: parcel.id },
        { parcelId: parcel.id },
        { orderRefId: orderId },
        { orderId },
      ],
      relations: { provider: { user: true } },
      order: { id: 'DESC' },
    });

    return { superAgent, transportProvider: assignment?.provider || null };
  }

  // Rolling-average rating + count on an entity that keeps its own
  // rating/count columns (SuperAgent, TransportProvider) — same math as
  // CommerceProfilesService.recordReview(), kept local since these two
  // fields live on the party's own entity, not a CommerceProfile.
  private async updateEntityRating(
    repo: Repository<any>,
    id: number,
    currentRating: number,
    currentCount: number,
    newRating: number,
  ): Promise<void> {
    const count = (currentCount || 0) + 1;
    const average = (Number(currentRating || 0) * (currentCount || 0) + newRating) / count;
    await repo.update(id, {
      rating: Number(average.toFixed(2)),
      totalRatings: count,
    });
  }

  // Best-effort dual-write into the type-agnostic CommerceProfile reputation
  // aggregator, matching store.service.ts's submitReview() precedent. Never
  // throws — a missing/unresolvable CommerceProfile shouldn't block delivery
  // confirmation.
  private async recordPartyReview(
    userId: number | undefined,
    type: CommerceProfileType,
    rating: number,
  ): Promise<void> {
    if (!userId) return;
    try {
      const profile = await this.commerceProfiles.findForUserByType(
        userId,
        type,
      );
      if (profile) await this.commerceProfiles.recordReview(profile.id, rating);
    } catch (e) {
      console.error('recordPartyReview failed:', e.message);
    }
  }

  // ── Confirm delivery via token (public — no auth needed) ─────────────────

  async confirmViaToken(
    token: string,
    data: {
      confirmed: boolean;
      rating?: number; // 1-5
      review?: string;
      reportNote?: string; // if not confirmed, what is the problem
      superAgentRating?: number; // 1-5
      superAgentReview?: string;
      transportRating?: number; // 1-5
      transportReview?: string;
    },
  ): Promise<{ success: boolean; message: string }> {
    const order = await this.repo.findOne({
      where: { confirmationToken: token },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order) throw new NotFoundException('Kiungo hakipatikani');

    const expiry = (order as any).confirmationTokenExpiry;
    if (expiry && new Date() > new Date(expiry)) {
      throw new BadRequestException('Kiungo kimekwisha muda');
    }
    if (order.status === OrderStatus.COMPLETED) {
      return { success: true, message: 'Umeshakuthibitisha bidhaa hii.' };
    }

    if (data.confirmed) {
      // ── CONFIRMED ─────────────────────────────────────────────────────────
      const isOnlineOrder =
        (order as any).source === 'online' || order.paymentStatus === 'paid';

      // Resolve who else the buyer can rate (Super Agent / Transport
      // Provider) server-side from the real Parcel/TransportAssignment
      // links — never trust client-supplied IDs for who gets rated.
      const { superAgent, transportProvider } =
        await this.resolveShippingParties(order.id);

      const confirmationFields = {
        status: OrderStatus.COMPLETED,
        buyerConfirmedAt: new Date(),
        completedAt: new Date(),
        confirmationToken: null, // invalidate token
        buyerRating: data.rating || null,
        buyerReview: data.review || null,
        reviewedAt: data.rating ? new Date() : null,
        ...(superAgent
          ? {
              superAgentRating: data.superAgentRating || null,
              superAgentReview: data.superAgentReview || null,
            }
          : {}),
        ...(transportProvider
          ? {
              transportRating: data.transportRating || null,
              transportReview: data.transportReview || null,
            }
          : {}),
      };
      if (isOnlineOrder) {
        // I2G: release escrow for online orders ONLY through the canonical operation (atomic with routing).
        await this.orderRelease.releaseSellerProceeds({ orderId: order.id, source: 'ESCROW_RELEASE',
          orderUpdate: confirmationFields,
          preflightInTransaction: manager => this.assertConfirmationTokenCurrent(order.id, token, manager),
          completeInTransaction: manager => this.assertLinkedParcelCustodyAllowsOrderCompletion(order, manager),
        });
      } else {
        await this.repo.manager.transaction(async manager => {
          await manager.query('SELECT id FROM public."order" WHERE id=$1 FOR UPDATE', [order.id]);
          const current = await manager.getRepository(Order).findOne({ where: { id: order.id } });
          if (!current || current.confirmationToken !== token || current.status === OrderStatus.COMPLETED) {
            throw new ConflictException('Order confirmation changed; reload the link');
          }
          await this.assertLinkedParcelCustodyAllowsOrderCompletion(order, manager);
          await manager.getRepository(Order).update(order.id, confirmationFields);
        });
      }
      await this.markClassifiedSoldIfLinked(order.id);

      await this.syncParcelDeliveredForOrder(order);

      // Notify seller
      const sellerPhone =
        order.seller?.phone || (order.seller as any)?.user?.phone;
      const productName =
        order.product?.name || (order as any).manualProductName || 'Bidhaa';
      const stars = '⭐'.repeat(data.rating || 0);
      const sellerId = (order.seller as any)?.id;
      // In-app notification
      if (sellerId) {
        const orderCommerceProfileId = (order as any).commerceProfileId ?? null;
        await this.inAppNotif.orderConfirmed(
          sellerId,
          order.id,
          productName,
          data.rating || undefined,
          data.review || undefined,
          orderCommerceProfileId,
        );
        if (isOnlineOrder) {
          await this.inAppNotif.payoutReleasedById(
            sellerId,
            Number(order.sellerAmount || 0),
            order.id,
            orderCommerceProfileId,
          );
        }
        if (data.rating) {
          await this.inAppNotif.reviewReceived(
            sellerId,
            data.rating,
            productName,
            order.product?.id,
            orderCommerceProfileId,
          );
        }
      }

      if (sellerPhone) {
        const msg = [
          `✅ Imethibitishwa! Mnunuzi amepokea bidhaa yako.`,
          ``,
          `📦 ${productName}`,
          data.rating ? `${stars} (${data.rating}/5)` : null,
          data.review ? `"${data.review}"` : null,
          ``,
          (order as any).paymentMethod === 'cod'
            ? `💵 Umepokea pesa ya bidhaa moja kwa moja kutoka kwa mnunuzi. KenteXa haihamishi pesa hii.`
            : isOnlineOrder
              ? `💰 Malipo yako ya TZS ${Number(order.sellerAmount || 0).toLocaleString()} yatatoka ndani ya saa 24.`
              : `📋 Agizo limekamilika. Rekodi imehifadhiwa.`,
        ]
          .filter(Boolean)
          .join('\n');

        await this.smsService.sendSms(sellerPhone, msg).catch(() => {});
      }

      // Increment sales count
      if (order.product?.id) {
        await this.productsService
          .incrementSalesCount(order.product.id)
          .catch(() => {});
      }

      // ── Update seller's aggregate rating ──────────────────────────────────
      if (order.seller?.id) {
        await this.updateSellerCompletionStats(order.seller.id, data.rating);
      }

      // ── Dual-write into CommerceProfile.rating (type-agnostic reputation
      // aggregator) for every party actually rated this round — seller,
      // Super Agent, Transport Provider — mirroring store.service.ts's
      // submitReview() precedent. Best-effort: never blocks confirmation.
      if (order.seller?.id && data.rating) {
        await this.recordPartyReview(
          order.seller.id,
          CommerceProfileType.BUSINESS,
          data.rating,
        );
      }
      if (superAgent && data.superAgentRating) {
        await this.recordPartyReview(
          superAgent.user?.id,
          CommerceProfileType.HUB,
          data.superAgentRating,
        );
        await this.updateEntityRating(
          this.superAgentRepo,
          superAgent.id,
          superAgent.rating,
          superAgent.totalRatings,
          data.superAgentRating,
        );
      }
      if (transportProvider && data.transportRating) {
        await this.recordPartyReview(
          transportProvider.user?.id,
          CommerceProfileType.TRANSPORT_PROVIDER,
          data.transportRating,
        );
        await this.updateEntityRating(
          this.transportProviderRepo,
          transportProvider.id,
          transportProvider.rating,
          transportProvider.totalRatings,
          data.transportRating,
        );
      }

      return {
        success: true,
        message: data.rating
          ? `Asante! Umepokea bidhaa na kutoa tathmini ya nyota ${data.rating}.`
          : 'Asante! Umekakiri kupokea bidhaa yako.',
      };
    } else {
      // ── DISPUTED ──────────────────────────────────────────────────────────
      await this.repo.update(order.id, {
        status: OrderStatus.DISPUTED,
        confirmationToken: null,
      });

      // Notify admin
      const sellerPhoneD =
        order.seller?.phone || (order.seller as any)?.user?.phone;
      const sellerIdD = (order.seller as any)?.id;
      if (sellerIdD) {
        await this.inAppNotif.disputeRaisedById(
          sellerIdD,
          order.id,
          order.trackingNumber || String(order.id),
          (order as any).commerceProfileId ?? null,
        );
      }
      const sellerPhone = sellerPhoneD;
      if (sellerPhone) {
        await this.smsService
          .sendSms(
            sellerPhone,
            `⚠️ Mnunuzi amesema hajapokea bidhaa. KenteXa itashughulikia. Agizo: ${order.trackingNumber || order.id}`,
          )
          .catch(() => {});
      }

      return {
        success: false,
        message:
          'Tatizo limeripotiwa. KenteXa itawasiliana nawe hivi karibuni.',
      };
    }
  }

  // ── Auto-confirm cron (runs daily at 8 AM) ────────────────────────────────
  // Auto-confirms delivered orders that buyer hasn't confirmed after:
  //   Local/offline: 3 days
  //   Intercity:     5 days

  @Cron('0 8 * * *', { timeZone: TANZANIA_TZ })
  async autoConfirmDeliveredOrders() {
    // Seller shipments handed over and paid but left open by an older path: complete them.
    await completeSettledSellerShipments(this.repo.manager).catch((e) =>
      console.error(`Seller-shipment completion sweep failed: ${(e as Error).message}`));
    const now = new Date();
    const threeDaysAgo = new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000);
    const fiveDaysAgo = new Date(now.getTime() - 5 * 24 * 60 * 60 * 1000);

    // Find delivered orders not yet confirmed
    const deliveredOrders = await this.repo.find({
      where: { status: OrderStatus.DELIVERED },
      relations: { seller: true, product: true },
    });

    let count = 0;
    for (const order of deliveredOrders) {
      const deliveredAt = (order as any).deliveredAt || order.updatedAt;
      if (!deliveredAt) continue;

      const isIntercity =
        (order as any).source === 'intercity' ||
        (order as any).shippingMethod === 'bus' ||
        (order as any).shippingMethod === 'courier';
      const threshold = isIntercity ? fiveDaysAgo : threeDaysAgo;

      if (new Date(deliveredAt) < threshold) {
        // I2G: the canonical release. An unroutable order stays unreleased (a BLOCKED routing entry
        // records why) and is skipped; every other error is isolated per order so one bad order
        // never stops the batch.
        try {
          await this.orderRelease.releaseSellerProceeds({
            orderId: order.id,
            source: 'AUTO_RELEASE',
            completeInTransaction: manager => this.assertLinkedParcelCustodyAllowsOrderCompletion(order, manager),
            orderUpdate: {
              status: OrderStatus.COMPLETED,
              buyerConfirmedAt: now,
              completedAt: now,
              autoConfirmed: true,
              confirmationToken: null,
            },
          });
        } catch (e) {
          if (e instanceof MoneyRoutingBlockedException) {
            console.warn(`Auto-release held for order #${order.id}: ${e.reason}`);
          } else {
            console.error(`Auto-release failed for order #${order.id}: ${(e as Error).message}`);
          }
          continue;
        }
        await this.markClassifiedSoldIfLinked(order.id);

        if (order.seller?.id) {
          // Every order this cron auto-completes is a real completion the
          // buyer never acted on — the majority-of-volume case this
          // undercount was missing entirely.
          await this.updateSellerCompletionStats(order.seller.id).catch(() => {});
        }

        await this.syncParcelDeliveredForOrder(order);

        // Notify seller
        const sellerPhone =
          order.seller?.phone || (order.seller as any)?.user?.phone;
        if (sellerPhone) {
          await this.smsService
            .sendSms(
              sellerPhone,
              isDirectPaymentOrder(order as any)
                // Release F: paid to the seller directly; KenteXa has nothing to pay out.
                ? `KenteXa: Agizo #${order.trackingNumber || order.id} limekamilika otomatiki (mnunuzi hakujibu siku ${isIntercity ? 5 : 3}).`
                : `⏰ Agizo #${order.trackingNumber || order.id} imethibitishwa otomatiki (mnunuzi hakujibu siku ${isIntercity ? 5 : 3}).\n💰 Malipo yatatoka hivi karibuni.`,
            )
            .catch(() => {});
        }
        count++;
      }
    }
    if (count > 0) console.log(`Auto-confirmed ${count} delivered orders`);
  }

  // ── Buyer: Raise dispute ──────────────────────────────────────────────────
  async raiseDispute(
    orderId: number,
    buyer: User,
    data: { reason: string; image?: string },
  ) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { buyer: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (!order.buyer || order.buyer.id !== buyer.id)
      throw new ForbiddenException('Not your order');
    if (
      ![
        OrderStatus.DELIVERED,
        OrderStatus.READY_PICKUP,
        OrderStatus.IN_TRANSIT,
      ].includes(order.status)
    ) {
      throw new BadRequestException('Cannot dispute at this stage');
    }

    await this.repo.update(orderId, {
      status: OrderStatus.DISPUTED,
      disputeReason: data.reason,
      disputeImage: data.image || null,
      disputedAt: new Date(),
      disputeOpenedAt: new Date(),
      escrowStatus: EscrowStatus.DISPUTED,
    });

    return { message: 'Dispute raised. Seller will respond within 24 hours.' };
  }

  // ── Admin: Resolve dispute ────────────────────────────────────────────────
  async resolveDispute(
    orderId: number,
    admin: User,
    data: { resolution: string; favour: 'buyer' | 'seller' },
  ) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status !== OrderStatus.DISPUTED)
      throw new BadRequestException('No active dispute');

    const isSeller = data.favour === 'seller';
    if (isSeller) {
      // I2G: seller favour = seller proceeds -> the ONE canonical release operation.
      await this.orderRelease.releaseSellerProceeds({
        orderId,
        source: 'DISPUTE_RESOLUTION',
        orderUpdate: {
          status: OrderStatus.COMPLETED,
          disputeResolution: data.resolution,
          buyerConfirmedAt: new Date(),
        },
      });
    } else {
      // Buyer favour is a REFUND, not seller proceeds: state change only (no gateway refund and no
      // wallet movement exists today). It also cancels any not-yet-routed seller-proceeds entry so
      // a refunded order can never later credit the seller.
      // Do not restore inventory here: this order reached the dispute/delivery
      // boundary, and a refund alone is not proof that sellable goods returned
      // to the seller. A verified physical return needs its own stock receipt.
      await this.repo.update(orderId, {
        status: OrderStatus.CANCELLED,
        payoutStatus: 'refunded',
        escrowStatus: EscrowStatus.REFUNDED,
        disputeResolution: data.resolution,
        buyerConfirmedAt: new Date(),
        fundsReleasedAt: null,
      });
      await this.orderRelease.recordBuyerRefund(orderId, 'dispute resolved in favour of buyer');
    }
    if (isSeller) await this.markClassifiedSoldIfLinked(orderId);

    // A dispute resolved in the seller's favour is a real completion too —
    // was never reflected in the seller's completedOrders/rating.
    if (isSeller && order.seller?.id) {
      await this.updateSellerCompletionStats(order.seller.id).catch(() => {});
    }

    return { message: `Dispute resolved in favour of ${data.favour}.` };
  }

  // ── Get My Orders ─────────────────────────────────────────────────────────
  async findMyOrders(user: User): Promise<Order[]> {
    return this.repo.find({
      where: { buyer: { id: user.id } },
      order: { createdAt: 'DESC' },
    });
  }

  // ── Get All Orders (Admin) ────────────────────────────────────────────────
  async findAll(): Promise<any[]> {
    const orders = await this.repo.find({ order: { createdAt: 'DESC' } });

    // offline_intercity orders (Super Agent counter sales) never have a
    // seller — createOfflineIntercityOrder() sets seller: null by design,
    // since there's no seller in that flow at all. The admin list showed a
    // blank "Muuzaji" column for these, indistinguishable from a data
    // error, and nothing separated them from seller_shipment orders
    // either. Resolve the Super Agent that actually handled each one via
    // shippingFeeCollectedByAgentId so the admin can see who's behind it.
    const agentIds = [
      ...new Set(
        orders
          .filter(
            (o: any) =>
              o.source === OrderSource.OFFLINE_INTERCITY &&
              o.shippingFeeCollectedByAgentId,
          )
          .map((o: any) => o.shippingFeeCollectedByAgentId),
      ),
    ];
    const agents = agentIds.length
      ? await this.superAgentRepo.find({ where: { id: In(agentIds) } })
      : [];
    const agentMap = new Map(agents.map((a) => [a.id, a]));

    return orders.map((o: any) => ({
      ...o,
      handlingSuperAgent: o.shippingFeeCollectedByAgentId
        ? {
            id: o.shippingFeeCollectedByAgentId,
            businessName:
              agentMap.get(o.shippingFeeCollectedByAgentId)?.businessName ||
              null,
          }
        : null,
    }));
  }

  // ── Financial Reconciliation — operator's money dashboard ─────────────────
  // Shows: escrow held, pending payouts, fees earned, by period.
  // This is the operator's financial health check — run daily.
  async getFinancialSummary() {
    const orders = await this.repo.find({
      where: { paymentStatus: 'paid' as any },
      relations: { seller: true, product: true },
    });

    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfWeek = new Date(now);
    startOfWeek.setDate(now.getDate() - now.getDay());
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    // Was `source !== 'offline'` for "online" — that silently folded
    // seller_shipment and offline_intercity orders into the online bucket
    // too, since neither literally equals 'offline'. Bucketed properly by
    // the real OrderSource values now.
    const online = orders.filter((o: any) => o.source === OrderSource.ONLINE);
    const offline = orders.filter(
      (o: any) =>
        o.source === OrderSource.OFFLINE ||
        o.source === OrderSource.OFFLINE_INTERCITY ||
        !o.source,
    );
    const invoiceOrders = orders.filter(
      (o: any) => o.source === OrderSource.SELLER_SHIPMENT,
    );

    // Escrow = money KenteXa is still holding for the seller. Was checking
    // o.status against 'confirmed'/'refunded' — neither is a real
    // OrderStatus value (only 'cancelled' is), so this never matched
    // correctly. escrowStatus is the field that actually tracks this.
    const pendingRelease = online.filter(
      (o: any) => o.escrowStatus === EscrowStatus.HOLDING,
    );
    const releasedToday = online.filter(
      (o: any) =>
        o.escrowStatus === EscrowStatus.RELEASED &&
        o.fundsReleasedAt &&
        new Date(o.fundsReleasedAt) >= startOfToday,
    );

    // Platform fees earned — a completed sale is DELIVERED or COMPLETED
    // (not the non-existent 'confirmed'); DELIVERED is included since fee
    // recognition shouldn't wait on the buyer confirming/the auto-confirm
    // cron running days later.
    const isFeeEligible = (o: any) =>
      [OrderStatus.DELIVERED, OrderStatus.COMPLETED].includes(o.status);
    const completedOnline = online.filter(isFeeEligible);

    const totalEscrowHeld = pendingRelease.reduce(
      (s, o) => s + Number(o.sellerAmount || 0),
      0,
    );
    const releasedTodayTotal = releasedToday.reduce(
      (s, o) => s + Number(o.sellerAmount || 0),
      0,
    );
    const totalPlatformFees = completedOnline.reduce(
      (s, o) => s + Number(o.platformFeeAmount || 0),
      0,
    );
    const totalOrderVolume = online.reduce(
      (s, o) => s + Number(o.totalAmount || 0),
      0,
    );
    const totalPendingPayouts = pendingRelease.reduce(
      (s, o) => s + Number(o.sellerAmount || 0),
      0,
    );

    // This month
    const thisMonth = online.filter(
      (o) => new Date(o.createdAt) >= startOfMonth,
    );
    const monthFees = thisMonth
      .filter(isFeeEligible)
      .reduce((s, o) => s + Number(o.platformFeeAmount || 0), 0);
    const monthVolume = thisMonth.reduce(
      (s, o) => s + Number(o.totalAmount || 0),
      0,
    );

    // This week
    const thisWeek = online.filter((o) => new Date(o.createdAt) >= startOfWeek);
    const weekFees = thisWeek
      .filter(isFeeEligible)
      .reduce((s, o) => s + Number(o.platformFeeAmount || 0), 0);
    const weekVolume = thisWeek.reduce(
      (s, o) => s + Number(o.totalAmount || 0),
      0,
    );

    // Last 7 days, bucketed by day — for the admin revenue chart. Built
    // from ALL paid orders (online + offline), not just online, since the
    // chart is meant to show total platform activity.
    const dailyRevenue: { date: string; revenue: number; orders: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const dayStart = new Date(startOfToday);
      dayStart.setDate(dayStart.getDate() - i);
      const dayEnd = new Date(dayStart);
      dayEnd.setDate(dayEnd.getDate() + 1);
      const dayOrders = orders.filter((o: any) => {
        const created = new Date(o.createdAt);
        return created >= dayStart && created < dayEnd;
      });
      dailyRevenue.push({
        date: dayStart.toISOString().slice(0, 10),
        revenue: parseFloat(
          dayOrders
            .reduce((s: number, o: any) => s + Number(o.totalAmount || 0), 0)
            .toFixed(2),
        ),
        orders: dayOrders.length,
      });
    }

    // Top sellers by completed revenue — across online + offline, since a
    // seller's real activity isn't limited to one channel. Never existed
    // before; the admin "Top Sellers" tab had nothing computing this.
    const completedAll = orders.filter(isFeeEligible);
    const sellerTotals = new Map<
      number,
      { sellerId: number; name: string; ordersCount: number; totalRevenue: number }
    >();
    for (const o of completedAll as any[]) {
      if (!o.seller?.id) continue;
      const entry = sellerTotals.get(o.seller.id) || {
        sellerId: o.seller.id,
        name: o.seller.storeName || o.seller.name || 'Muuzaji',
        ordersCount: 0,
        totalRevenue: 0,
      };
      entry.ordersCount += 1;
      entry.totalRevenue += Number(o.sellerAmount || 0);
      sellerTotals.set(o.seller.id, entry);
    }
    const topSellers = [...sellerTotals.values()]
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .slice(0, 10)
      .map((s) => ({ ...s, totalRevenue: parseFloat(s.totalRevenue.toFixed(2)) }));

    // Order counts by status
    const byStatus = online.reduce((acc: any, o: any) => {
      acc[o.status] = (acc[o.status] || 0) + 1;
      return acc;
    }, {});

    return {
      // Escrow
      totalEscrowHeld: parseFloat(totalEscrowHeld.toFixed(2)),
      pendingEscrow: parseFloat(totalEscrowHeld.toFixed(2)),
      totalPendingPayouts: parseFloat(totalPendingPayouts.toFixed(2)),
      pendingReleaseCount: pendingRelease.length,
      releasedToday: parseFloat(releasedTodayTotal.toFixed(2)),

      // Revenue
      totalPlatformFees: parseFloat(totalPlatformFees.toFixed(2)),
      platformFees: parseFloat(totalPlatformFees.toFixed(2)),
      totalOrderVolume: parseFloat(totalOrderVolume.toFixed(2)),
      totalRevenue: parseFloat(totalOrderVolume.toFixed(2)),
      gmv: parseFloat(totalOrderVolume.toFixed(2)),

      // This month
      monthFees: parseFloat(monthFees.toFixed(2)),
      monthVolume: parseFloat(monthVolume.toFixed(2)),
      monthRevenue: parseFloat(monthVolume.toFixed(2)),
      monthOrders: thisMonth.length,

      // This week
      weekFees: parseFloat(weekFees.toFixed(2)),
      weekVolume: parseFloat(weekVolume.toFixed(2)),
      weekRevenue: parseFloat(weekVolume.toFixed(2)),
      weekOrders: thisWeek.length,

      // Counts
      totalOnlineOrders: online.length,
      totalOfflineOrders: offline.length,
      onlineOrders: online.length,
      offlineOrders: offline.length,
      invoiceOrders: invoiceOrders.length,
      totalOrders: online.length + offline.length + invoiceOrders.length,
      byStatus,

      // New
      dailyRevenue,
      topSellers,
    };
  }

  // ── Seller rating — called after buyer confirms delivery ──────────────────
  async rateSellerForOrder(
    orderId: number,
    buyer: User,
    rating: number,
    comment?: string,
  ) {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { seller: true, buyer: true, product: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.buyer?.id !== buyer.id)
      throw new ForbiddenException('Not your order');
    if (
      ![OrderStatus.DELIVERED, OrderStatus.COMPLETED].includes(order.status)
    ) {
      throw new BadRequestException('Order must be delivered before rating');
    }
    if (rating < 1 || rating > 5)
      throw new BadRequestException('Rating must be 1–5');

    const seller = order.seller;
    if (!seller) throw new BadRequestException('No seller on this order');

    const existing = await this.reviewRepo.findOne({
      where: { order: { id: orderId }, buyer: { id: buyer.id } },
    });
    if (existing) throw new BadRequestException('You already rated this order');

    const businessProfile = await this.commerceProfiles
      .findForUserByType(seller.id, CommerceProfileType.BUSINESS)
      .catch(() => null);

    await this.reviewRepo.save(
      this.reviewRepo.create({
        buyer: { id: buyer.id } as User,
        seller: { id: seller.id } as User,
        order: { id: orderId } as Order,
        rating,
        comment: comment || null,
        verified: true,
        commerceProfileId: businessProfile?.id ?? null,
      }),
    );

    if (businessProfile) {
      await this.commerceProfiles
        .recordReview(businessProfile.id, rating)
        .catch(() => {});
    }

    // Recalculate seller's aggregate rating from actual review rows
    const allReviews = await this.reviewRepo.find({
      where: { seller: { id: seller.id } },
    });
    const newRating = parseFloat(
      (
        allReviews.reduce((sum, r) => sum + r.rating, 0) / allReviews.length
      ).toFixed(2),
    );

    await this.userRepo.update(seller.id, {
      rating: newRating,
      reviewsCount: allReviews.length,
    });

    // Mark order as rated so buyer can't double-rate
    await this.repo.update(orderId, { sellerRated: true });

    const productName =
      order.product?.name || order.manualProductName || 'bidhaa yako';
    await this.inAppNotif
      .reviewReceived(
        seller.id,
        rating,
        productName,
        order.product?.id,
        businessProfile?.id ?? null,
      )
      .catch(() => {});

    return {
      success: true,
      newRating,
      message: 'Ukadiriaji umepokewa. Asante!',
    };
  }

  // ── Get Order Detail ────────────────────────────────────────────────────── ──────────────────────────────────────────────────────
  async getOrderDetail(
    orderId: number,
    user: User,
    roleContext?: RoleContext,
  ): Promise<Order> {
    const order = await this.repo.findOne({
      where: { id: orderId },
      relations: { product: true, seller: true, buyer: true },
    });
    if (!order) throw new NotFoundException('Order not found');

    // Allow: buyer, seller, admin, creator of offline order, or an
    // authorized team member of the seller. Admin authority comes from the
    // CURRENTLY ACTIVE RoleContext, never the legacy User.role field — an
    // admin operating as buyer/seller must not retain this override.
    const isBuyer = order.buyer && order.buyer.id === user.id;
    const isSeller = order.seller && order.seller.id === user.id;
    const isCreator = order.createdByUserId === user.id;
    const isAdmin = roleContext?.roleType === AccountRoleType.ADMIN;
    const isAuthorizedStaff =
      !isBuyer &&
      !isSeller &&
      !isCreator &&
      !isAdmin &&
      order.seller?.id &&
      (await this.sellerScope.isAuthorizedFor(
        user,
        order.seller.id,
        'canViewOrders',
      ));

    if (!isBuyer && !isSeller && !isCreator && !isAdmin && !isAuthorizedStaff) {
      throw new ForbiddenException('Access denied');
    }

    return order;
  }

  // ── Update Order Status (Admin) ───────────────────────────────────────────
  async updateStatus(id: number, status: OrderStatus): Promise<Order> {
    const order = await this.repo.findOne({ where: { id } });
    if (!order) throw new NotFoundException('Order not found');
    order.status = status;
    return this.repo.save(order);
  }

  /**
   * Reverse the exact stock movement linked to a checkout order.
   * Allocation row lock + stock movement + reversed marker share one transaction,
   * so retries cannot restore the same units twice.
   *
   * Location-managed allocations are restored to the exact location recorded by
   * the original deduction movement; the compensating movement and reversed marker
   * are committed in the same transaction, never as a global-stock fallback.
   */
  private async reverseOrderStockAllocation(
    manager: EntityManager,
    orderId: number,
    userId: number | null,
  ): Promise<boolean> {
    const [allocation] = queryRows(await manager.query(
      `SELECT id, "productId", "stockMode", "stockLocationId", quantity,
              "deductionMovementId", status
         FROM public.pos_stock_allocation
        WHERE "orderId" = $1
        FOR UPDATE`,
      [orderId],
    ));
    if (!allocation) return false;
    if (allocation.status === PosStockAllocationStatus.REVERSED) return true;

    const productId = Number(allocation.productId);
    const quantity = Number(allocation.quantity);
    if (!Number.isInteger(productId) || productId <= 0 || !Number.isInteger(quantity) || quantity <= 0) {
      throw new Error(`Invalid stock allocation for order #${orderId}`);
    }

    // Verify the immutable source movement before applying any compensation.
    // This prevents a malformed allocation from restoring a different product,
    // quantity, order, or location than the deduction it claims to reverse.
    const [deduction] = queryRows(await manager.query(
      `SELECT "productId", delta, "referenceType", "referenceId", "stockLocationId"
         FROM public.inventory_movement
        WHERE id = $1
        FOR UPDATE`,
      [allocation.deductionMovementId],
    ));
    if (
      !deduction ||
      Number(deduction.productId) !== productId ||
      Number(deduction.delta) !== -quantity ||
      deduction.referenceType !== 'order' ||
      Number(deduction.referenceId) !== orderId
    ) {
      throw new Error(`Original stock deduction does not match allocation for order #${orderId}`);
    }

    let reversalMovementId: number;
    if (allocation.stockMode === PosStockAllocationMode.LEGACY_SHARED && allocation.stockLocationId == null) {
      if (deduction.stockLocationId != null) {
        throw new Error(`Legacy stock allocation points to a location movement for order #${orderId}`);
      }
      const reversal = await this.productsService.decreaseStockWithMovement(
        productId,
        -quantity,
        InventoryMovementReason.ORDER_CANCELLED,
        { referenceType: 'order', referenceId: orderId, userId: userId ?? undefined, manager },
      );
      if (!reversal.movement?.id) {
        throw new Error(`Stock reversal for order #${orderId} did not create an inventory movement`);
      }
      reversalMovementId = Number(reversal.movement.id);
    } else if (
      allocation.stockMode === PosStockAllocationMode.LOCATION_MANAGED &&
      allocation.stockLocationId != null
    ) {
      const locationId = Number(allocation.stockLocationId);
      if (Number(deduction.stockLocationId) !== locationId) {
        throw new Error(`Original stock location does not match allocation for order #${orderId}`);
      }

      // Preserve the exact source location recorded at deduction time. Never
      // consult the outlet's current default: outlet configuration may change.
      const [product] = queryRows(await manager.query(
        `SELECT id, stock FROM public.product WHERE id = $1 FOR UPDATE`,
        [productId],
      ));
      if (!product) throw new NotFoundException('Product not found during stock reversal');

      const [balance] = queryRows(await manager.query(
        `SELECT id, quantity FROM public.pos_stock_balance
          WHERE "productId" = $1 AND "stockLocationId" = $2
          FOR UPDATE`,
        [productId, locationId],
      ));
      if (!balance) {
        throw new Error(
          `Original stock balance is missing for product #${productId} at location #${locationId}; reversal was not applied`,
        );
      }

      const [updatedBalance] = queryRows(await manager.query(
        `UPDATE public.pos_stock_balance
            SET quantity = quantity + $3, "updatedAt" = now()
          WHERE id = $1 AND "productId" = $2
          RETURNING quantity`,
        [balance.id, productId, quantity],
      ));
      if (!updatedBalance) throw new Error(`Location stock restoration failed for order #${orderId}`);

      const [updatedProduct] = queryRows(await manager.query(
        `UPDATE public.product SET stock = stock + $2, "updatedAt" = now()
          WHERE id = $1 RETURNING stock`,
        [productId, quantity],
      ));
      if (!updatedProduct) throw new Error(`Compatibility stock restoration failed for order #${orderId}`);

      const [movement] = queryRows(await manager.query(
        `INSERT INTO public.inventory_movement
          ("productId", delta, reason, "referenceType", "referenceId",
           "stockLocationId", "locationBalanceAfter", "balanceAfter", note, "createdByUserId")
         VALUES ($1, $2, $3, 'order', $4, $5, $6, $7, $8, $9)
         RETURNING id`,
        [
          productId,
          quantity,
          InventoryMovementReason.ORDER_CANCELLED,
          orderId,
          locationId,
          Number(updatedBalance.quantity),
          Number(updatedProduct.stock),
          `Order #${orderId} stock restored to original location`,
          userId,
        ],
      ));
      if (!movement?.id) throw new Error(`Location stock reversal movement missing for order #${orderId}`);
      reversalMovementId = Number(movement.id);
    } else {
      throw new BadRequestException('Stock allocation mode/location is invalid; stock was not restored.');
    }

    const markedReversed = await manager.getRepository(PosStockAllocation).update(
      { id: Number(allocation.id), status: allocation.status },
      {
        status: PosStockAllocationStatus.REVERSED,
        reversalMovementId,
        reversedAt: new Date(),
        reversalError: null,
      },
    );
    if (markedReversed.affected !== 1) {
      throw new Error(`Stock allocation state changed while reversing order #${orderId}; transaction rolled back`);
    }
    return true;
  }

  // ── Cancel Order ──────────────────────────────────────────────────────────
  async cancel(id: number, user: User, roleContext?: RoleContext) {
    const result = await this.repo.manager.transaction(async (manager) => {
      const [order] = queryRows(await manager.query(
        `SELECT id, status::text AS status, "buyerId", "productId", quantity, "sellerId"
           FROM public."order" WHERE id = $1 FOR UPDATE`,
        [id],
      ));
      if (!order) throw new NotFoundException('Order not found');
      const isActiveAdmin = roleContext?.roleType === AccountRoleType.ADMIN;
      if (Number(order.buyerId) !== Number(user.id) && !isActiveAdmin) {
        throw new ForbiddenException('Access denied');
      }
      if (order.status !== OrderStatus.PENDING_PAYMENT) {
        throw new BadRequestException('Only pending orders can be cancelled');
      }
      const hadAllocation = await this.reverseOrderStockAllocation(manager, id, user.id);
      // Legacy orders have no allocation row. Restore their shared stock before
      // committing cancellation, using this same transaction so a failed
      // inventory write cannot leave a cancelled order with missing stock.
      if (!hadAllocation && order.productId) {
        await this.productsService.decreaseStock(
          Number(order.productId),
          -Number(order.quantity || 1),
          InventoryMovementReason.ORDER_CANCELLED,
          { referenceType: 'order', referenceId: id, userId: user.id, manager },
        );
      }
      await manager.query(
        `UPDATE public."order" SET status = 'cancelled', "updatedAt" = now() WHERE id = $1`,
        [id],
      );
      return { order, hadAllocation, isActiveAdmin };
    });

    const cancelledSellerProfile = result.order.sellerId
      ? await this.commerceProfiles
          .findForUserByType(Number(result.order.sellerId), CommerceProfileType.BUSINESS)
          .catch(() => null)
      : null;
    this.activityEvents.record({
      eventType: 'ORDER_CANCELLED',
      category: ActivityCategory.COMMERCE,
      actorId: user.id,
      actorType: result.isActiveAdmin ? 'admin' : 'buyer',
      businessId: cancelledSellerProfile?.id ?? null,
      relatedUserId: result.order.sellerId ?? null,
      targetType: 'order',
      targetId: id,
    });

    return { message: 'Order cancelled successfully' };
  }

  async findOne(id: number, user: User): Promise<Order> {
    return this.getOrderDetail(id, user);
  }

  // ── Get available delivery methods for buyer address + product ───────────
  // ── Release F: marketplace payment mode (MARKETPLACE_PAYMENT_MODE) ─────────
  /**
   * What the checkout may offer for this product and the buyer's region.
   * cod_lipa: 'cod' (same city only, and only if the seller allows COD for the
   * product) and 'lipa_namba' (only if the seller has set one). online: the
   * old process. The seller's Lipa Namba is returned only when it is offered.
   */
  async getPaymentOptions(productId: number, buyerRegionId: number | null) {
    const product = await this.productsService.findOne(productId);
    const mode = marketplacePaymentMode();
    if (mode === 'online') {
      const codEnabled = !!(product as any).codEnabled && (product as any).productType !== 'digital';
      return { mode, sameCity: null, options: codEnabled ? ['online', 'cod'] : ['online'], lipaNamba: null };
    }
    const ctx = await this.directPaymentContext(product, buyerRegionId);
    return {
      mode,
      sameCity: ctx.sameCity,
      options: ctx.options,
      lipaNamba: ctx.options.includes('lipa_namba') ? ctx.lipaNamba : null,
    };
  }

  private async directPaymentContext(product: any, buyerRegionId: number | null) {
    const sellerUserId = product?.seller?.id ?? null;
    // The seller's own profile: the approved one first if the account has several.
    const seller: any = sellerUserId
      ? (await this.repo.manager.query(
          `SELECT "regionId", "businessRegion", "lipaNamba", "lipaNambaName" FROM public.seller_profile
            WHERE "userId" = $1 ORDER BY (status = 'approved') DESC, id ASC LIMIT 1`, [sellerUserId]))[0] ?? null
      : null;
    const buyerRegion: any = buyerRegionId
      ? (await this.repo.manager.query(`SELECT id, name FROM public.tz_region WHERE id = $1`, [buyerRegionId]))[0] ?? null
      : null;
    const digital = product?.productType === 'digital';
    const sameCity = !digital && !!buyerRegion && isSameRegion(
      { regionId: buyerRegion.id, regionName: buyerRegion.name },
      { regionId: seller?.regionId ?? null, regionName: seller?.businessRegion ?? null },
    );
    const lipaNamba = seller?.lipaNamba ? { number: seller.lipaNamba as string, name: (seller.lipaNambaName as string) || null } : null;
    const options = directPaymentOptions({
      sameCity, codEnabled: !!product?.codEnabled, digital, sellerHasLipaNamba: !!lipaNamba,
    });
    return { sameCity, options, lipaNamba };
  }

  async getDeliveryMethods(buyerAddress: string, productId: number, opts: DeliveryMethodsOptions = {}) {
    const product = withSale(await this.productsService.findOne(productId));
    const quantity = Math.max(1, Math.floor(Number(opts.quantity) || 1));

    const DAR_KEYWORDS = [
      'kariakoo',
      'ilala',
      'kisutu',
      'upanga',
      'kinondoni',
      'mikocheni',
      'mwenge',
      'sinza',
      'ubungo',
      'kimara',
      'mbezi',
      'temeke',
      'mbagala',
      'kigamboni',
      'bunju',
      'tegeta',
      'boko',
      'kunduchi',
      'msasani',
      'masaki',
      'oyster bay',
      'dar es salaam',
      'dar',
      'dsm',
      'mwananyamala',
      'magomeni',
      'tandale',
      'manzese',
      'kijitonyama',
      'yombo',
      'tandika',
      'mtoni',
      'kurasini',
      'mbweni',
      'mbezi louis',
      'mbezi beach',
      'kibamba',
      "chang'ombe",
    ];

    const BATCH_ZONES: Record<string, string[]> = {
      Mbagala: ['mbagala', 'yombo', 'tandika'],
      Bunju: ['bunju', 'mbweni', 'boko', 'tegeta'],
      Mbezi: ['mbezi', 'kimara', 'kibamba'],
      Kigamboni: ['kigamboni', 'kurasini', 'mtoni'],
      Kinondoni: [
        'kinondoni',
        'mwenge',
        'mikocheni',
        'sinza',
        'msasani',
        'masaki',
        'oyster bay',
      ],
    };

    const lower = (buyerAddress || '').toLowerCase();
    const buyerInDar = DAR_KEYWORDS.some((kw) => lower.includes(kw));
    const sellerCity = (product as any).sellerCity || 'Dar es Salaam';
    const sellerInDar = !sellerCity || sellerCity.toLowerCase().includes('dar');
    // The picked place's region decides first (Arusha to Arusha is the same town too).
    const isSameCity = (buyerInDar && sellerInDar) || samePlace(opts.place?.regionName, sellerCity);

    let batchZone: string | null = null;
    for (const [zone, keywords] of Object.entries(BATCH_ZONES)) {
      if (keywords.some((kw) => lower.includes(kw))) {
        batchZone = zone;
        break;
      }
    }

    const basePrice = Number(product.basePrice || 0);
    const BATCH_FEE = 3000;
    // The shipment engine's prices for this trip (owner 2026-10-25: the seller no
    // longer sets a delivery price). A method the engine cannot price is not offered.
    // KenteXa is growing (owner 2026-10-25): where the engine has no transport yet the
    // order is still placed and the seller chooses how to ship ('direct').
    // No price is shown when no office or agent has one (owner 2026-11-09): fee null, never "Bure".
    const sellerArranges = {
      key: 'direct', label: 'Muuzaji atapanga usafiri', icon: '📦', fee: null as number | null, noPrice: true, totalPrice: basePrice * quantity,
      desc: 'KenteXa haina bei ya usafiri huko bado; muuzaji atachagua njia ya kutuma na kukuambia gharama',
    };
    const shop = await this.sellerShopPlace((product as any).seller?.id, sellerCity);
    const fees = await engineDeliveryFees(this.serviceOffers, {
      fromCity: sellerCity,
      toCity: isSameCity ? sellerCity : (opts.place?.regionName || String(buyerAddress || '').split(',').map((p) => p.trim()).filter(Boolean).pop() || ''),
      origin: String(shop?.label || (product as any).seller?.businessLocation || sellerCity), destination: String(buyerAddress || ''),
      originPlace: shop?.placeRef ?? null, originPoint: shop?.point ?? null, destinationPlace: checkoutPlaceRef(opts.place),
      // One parcel: every item's weight (owner 2026-11-09).
      weightKg: (Number((product as any).weightKg) || 1) * quantity, sameCity: isSameCity, declaredValue: basePrice * quantity,
      rateCard: isSameCity && this.bodaRateCard
        ? () => this.bodaRateCard!.feeBetween(String((product as any).seller?.businessLocation || sellerCity), String(buyerAddress || ''))
        : undefined,
    });

    if (!isSameCity) {
      return {
        isSameCity: false,
        batchZone: null,
        methods: fees.intercity == null ? [sellerArranges] : [
          {
            key: 'agent',
            label: 'Usafiri hadi mkoa wako',
            icon: '🏢',
            fee: fees.intercity,
            totalPrice: basePrice * quantity + fees.intercity,
            desc: `${fees.office?.officeName || 'Ofisi ya usafirishaji'} inaupeleka mji wako; unachukua ofisini`,
            // The exact office this price is (bestOffice): kept on the order for the seller's form.
            office: fees.office ?? null,
          },
        ],
      };
    }

    // Dar es Salaam is priced by zone (owner approved 2026-11-02). A buyer place KenteXa
    // does not know is never guessed: the checkout asks the buyer to pick their area.
    if (typeof this.bodaRateCard?.quote === 'function' && /dar/i.test(String(sellerCity || ''))) {
      const q = await this.bodaRateCard!.quote(String((product as any).seller?.businessLocation || sellerCity), String(buyerAddress || '')).catch(() => null);
      if (q && q.fromZone && !q.toZone) return { isSameCity: true, batchZone, methods: [], areaUnknown: true };
    }

    const methods: any[] = fees.sameCity == null ? [] : [
      {
        key: 'boda',
        label: 'Wakala wa karibu',
        icon: '🛵',
        fee: fees.sameCity,
        totalPrice: basePrice * quantity + fees.sameCity,
        desc: 'Wakala anachukua kwa muuzaji na kukuletea mlangoni, siku hiyo hiyo',
      },
    ];

    if (batchZone) {
      methods.push({
        key: 'kentexa_delivery',
        label: 'Van ya mtaa',
        icon: '🚐',
        fee: BATCH_FEE,
        totalPrice: basePrice * quantity + BATCH_FEE,
        desc: `Van inakuja ${batchZone} kila siku — TZS ${BATCH_FEE.toLocaleString()} tu`,
        batchZone,
        cutoffTime: '7:00 AM',
        estimatedArrival: '10:00 AM',
      });
    }

    if (!methods.length) methods.push(sellerArranges);
    return { isSameCity: true, batchZone, methods };
  }

  /** The seller's shop place for this town (set on the send form, seller_pickup_place), or null. */
  private async sellerShopPlace(sellerUserId: unknown, city: string) {
    if (!(Number(sellerUserId) > 0) || typeof this.repo?.manager?.query !== 'function') return null;
    const rows: any[] = await this.repo.manager.query(
      `SELECT city, region, label, "providerKey", "providerPlaceId", latitude, longitude
         FROM public.seller_pickup_place WHERE "userId" = $1::int ORDER BY "updatedAt" DESC`, [Number(sellerUserId)]).catch(() => []);
    const row = (rows || []).find((r) => samePlace(r.city || r.region, city));
    if (!row) return null;
    return {
      label: String(row.label || ''),
      placeRef: row.providerKey && row.providerPlaceId ? { providerKey: String(row.providerKey), providerPlaceId: String(row.providerPlaceId) } : null,
      point: geoPoint(row.latitude, row.longitude),
    };
  }

  // ── Seller creates order on behalf of customer ──────────────────────────
  // Customer paid outside KenteXa — seller acts as proxy buyer
  async createOnBehalf(
    seller: User,
    dto: {
      productId: number;
      quantity: number;
      buyerName: string;
      buyerPhone: string;
      deliveryAddress: string;
      shippingMethod?: string;
      notes?: string;
      paymentMethod?: string;
      stockLocationId?: number;
      paymentRef?: string;
      busCompany?: string;
      busTicketNumber?: string;
      externalTrackingRef?: string;
      // IGNORED for authority (I2G): the acting CommerceProfile/workspace come from the
      // authenticated RoleContext scope, never from the payload.
      commerceProfileId?: number;
    },
    scope?: SellerScope,
  ) {
    const product = withSale(await this.productsService.findOne(dto.productId));
    if (!product) throw new NotFoundException('Product not found');
    if (product.seller?.id !== seller.id)
      throw new ForbiddenException('Not your product');
    // Same-owner Business A must not sell Business B's product (and a legacy Seller never a Business's).
    assertResourceInBusinessScope(scope, (product as any).workspaceId);
    if (!product.isAvailable)
      throw new BadRequestException('Product not available');
    if (product.stock < dto.quantity)
      throw new BadRequestException('Insufficient stock');

    // I2G: actor identity is the RoleContext's (scope), never the client's commerceProfileId.
    const actorProfileId = scope?.commerceProfileId ?? null;
    let senderDisplayName = (seller as any).storeName || seller.name;
    if (actorProfileId) {
      const profile = await this.commerceProfiles
        .findById(actorProfileId)
        .catch(() => null);
      if (profile?.displayName) senderDisplayName = profile.displayName;
    }
    // Creation authority: the order is stamped with the acting Business workspace only when the
    // product provably belongs to it; otherwise it stays NULL (legacy / Personal).
    const orderWorkspaceId =
      ownershipFlag('ORDER_WORKSPACE_STAMP') &&
      scope?.workspaceId != null &&
      (product as any).workspaceId === scope.workspaceId
        ? scope.workspaceId
        : null;

    const basePrice = Number(product.basePrice || 0);
    const deliveryFee = Number(product.deliveryFee || 0);
    const totalAmount = (basePrice + deliveryFee) * dto.quantity;
    const baseAmount = basePrice * dto.quantity;
    const deliveryAmount = deliveryFee * dto.quantity;
    const chosenMethod =
      dto.shippingMethod || product.shippingMethod || 'agent';

    // ── ZERO FEE RULE FOR MANUAL ORDERS ──────────────────────────────────────
    // The buyer paid the SELLER directly (M-Pesa, cash) — KenteXa never holds
    // this money. There is therefore NO platform fee and NO payout owed to the
    // seller from KenteXa; the seller already has 100% of the sale in hand.
    // We deliberately skip calcCommission() here — using it would silently
    // create a phantom payout obligation that doesn't exist.
    const platformFee = 0;
    const sellerAmount = 0; // KenteXa owes nothing — not "haven't paid yet", genuinely zero

    const order = this.repo.create({
      // No buyer account — use manual fields
      buyer: null,
      manualBuyerName: dto.buyerName,
      manualBuyerPhone: dto.buyerPhone,
      phone: dto.buyerPhone,
      product,
      seller,
      productNameSnapshot: product.name,
      modelSnapshot: (product as any).model ?? null,
      skuSnapshot: (product as any).sku ?? null,
      variantAttributesSnapshot: (product as any).variantAttributes ?? null,
      quantity: dto.quantity,
      totalAmount,
      baseAmount,
      deliveryAmount,
      sellerAmount,
      platformFee,
      agentCommissionAmount: 0,
      deliveryAddress: dto.deliveryAddress,
      shippingMethod: chosenMethod,
      // Mark as paid since seller confirmed payment received
      paymentStatus: 'paid' as any,
      status: 'preparing' as any,
      source: 'offline' as any,
      createdByUserId: seller.id,
      notes: dto.notes || null,
      busCompany: dto.busCompany || null,
      busTicketNumber: dto.busTicketNumber || null,
      externalTrackingRef: dto.externalTrackingRef || null,
      // Authorized above (isAuthorizedFor) but was only ever used for
      // senderDisplayName — never actually persisted, so this manual sale
      // had no way to be attributed to a specific business afterward
      // (profile-architecture-audit-2026-08 Stage 6).
      commerceProfileId: actorProfileId ?? (product as any).commerceProfileId ?? null,
      workspaceId: orderWorkspaceId,
    } as any);

    const { saved, stockDepleted } = await this.repo.manager.transaction(async (manager) => {
      const created = await manager.getRepository(Order).save(order as any) as unknown as Order;
      const deduction = await this.deductOrderStockWithinTransaction(
        manager, product.id, dto.quantity, created.id, seller.id,
        {
          reason: InventoryMovementReason.MANUAL,
          stockLocationId: dto.stockLocationId ?? null,
          requireExplicitLocation: true,
        },
      );
      await manager.getRepository(PosStockAllocation).save(
        manager.getRepository(PosStockAllocation).create({
          orderId: created.id,
          productId: product.id,
          stockMode: deduction.stockMode,
          stockLocationId: deduction.stockLocationId,
          quantity: dto.quantity,
          deductionMovementId: deduction.movementId,
          reversalMovementId: null,
          status: PosStockAllocationStatus.ACTIVE,
          reversedAt: null,
          reversalError: null,
        }),
      );
      const trackingNumber = `KTX-ORD-${created.id}`;
      await manager.getRepository(Order).update(created.id, { trackingNumber });
      created.trackingNumber = trackingNumber;
      return { saved: created, stockDepleted: deduction.soldOut };
    });
    if (stockDepleted) {
      await this.productsService.notifyStockDepleted(product.id, product.name, product.sellerId);
    }

    // ── Manual-order payment confirmation ───────────────────────────────
    // Same treatment as createSellerShipment()'s manual-payment flow:
    // a real receipted Invoice (recordManualPayment — the same generator
    // every other manual payment in the app uses) plus a branded SMS to
    // the buyer, never claiming Kentexa processed money the seller
    // collected directly. Fires exactly once, inline in this create call
    // — no separate "mark paid" step exists that could re-trigger it.
    const invoice = await this.invoicesService.recordManualPayment(
      saved as any,
      {
        amount: totalAmount,
        paymentMethod: dto.paymentMethod || 'cash',
        payerName: dto.buyerName,
        payerPhone: dto.buyerPhone,
      },
    );

    let buyerPaymentSmsSent = false;
    try {
      buyerPaymentSmsSent = await this.smsService.sendSms(
        dto.buyerPhone,
        `Habari ${dto.buyerName}, ${senderDisplayName} imepokea malipo yako ya TZS ${totalAmount.toLocaleString()} kwa ${product.name} (Oda: ${trackingNumber}).\n\n` +
          `Risiti: ${invoice.receiptNumber}\n\n` +
          `Verified by Kentexa`,
      );
    } catch (e: any) {
      // Non-fatal — order and receipt already exist regardless
      console.error('Manual order payment SMS failed:', e.message);
    }

    return {
      success: true,
      orderId: saved.id,
      trackingNumber,
      buyerName: dto.buyerName,
      productName: product.name,
      receipt: {
        receiptNumber: invoice.receiptNumber,
        amount: totalAmount,
        paymentMethod: dto.paymentMethod || 'cash',
        buyerPaymentSmsSent,
      },
      sellerStoreName: (seller as any).storeName || seller.name || null,
      totalAmount,
      message: `Agizo #${saved.id} limeundwa. Nambari ${trackingNumber} imetumwa kwa ${dto.buyerPhone}`,
    };
  }

  // ── Admin: force change order status ────────────────────────────────────
  // Route is already gated by RolesGuard/@Roles(ADMIN, MANAGER) — this check
  // is defense-in-depth against the SAME resolved RoleContext, never the
  // legacy admin.role field (an admin operating as another role loses this
  // override until they switch back).
  /**
   * Admin removes an order (owner 2026-10-25: "give admin the way to delete some
   * orders; deleting is not working" -- the admin button used the buyer's cancel,
   * which accepts only unpaid orders and dropped the reason).
   *
   * The order is cancelled, never erased: money, custody and activity records stay
   * as they are (they are the audit trail). Its parcel, if it never left the seller,
   * leaves every office and agent list; stock comes back. One activity event with
   * the reason. Refused once the parcel is with an office or on the way, once it is
   * delivered, or when the buyer paid online (refund first).
   */
  async adminCancel(orderId: number, admin: User, reason: unknown, roleContext: RoleContext) {
    if (roleContext?.roleType !== AccountRoleType.ADMIN && roleContext?.roleType !== AccountRoleType.MANAGER) {
      throw new ForbiddenException('Admin only');
    }
    const why = typeof reason === 'string' ? reason.trim().slice(0, 300) : '';
    if (why.length < 3) throw new BadRequestException('Andika sababu ya kufuta oda (angalau herufi 3).');

    const result = await this.repo.manager.transaction(async (m) => {
      const [o] = queryRows(await m.query(
        `SELECT id, status::text AS status, "paymentMethod"::text AS "paymentMethod", "paymentStatus"::text AS "paymentStatus",
                "productId", quantity, "sellerId", "buyerId"
           FROM public."order" WHERE id = $1 FOR UPDATE`, [orderId]));
      if (!o) throw new NotFoundException('Order not found');
      if (o.status === OrderStatus.CANCELLED) {
        // A cancelled order may have been closed by dispute resolution, where
        // a refund does not prove that goods physically returned. Cancellation
        // itself is atomic with reversal in this workflow, so a replay must be
        // a no-op rather than an opportunity to restore an unverified return.
        return { o, replay: true, parcels: 0, hadAllocation: false };
      }
      if ([OrderStatus.DELIVERED, OrderStatus.COMPLETED].includes(o.status)) {
        throw new BadRequestException('Oda hii imeshafikishwa kwa mnunuzi; haiwezi kufutwa.');
      }
      if (o.paymentMethod === OrderPaymentMethod.ONLINE && ['paid', 'upfront_paid'].includes(o.paymentStatus)) {
        throw new BadRequestException('Mnunuzi alilipa mtandaoni. Mrudishie pesa kwanza, kisha ufute oda.');
      }
      const parcels: any[] = queryRows(await m.query(
        `SELECT id, status::text AS status, "shipmentId" FROM public.parcel WHERE "orderId" = $1 FOR UPDATE`, [orderId]));
      if (parcels.some((p) => !['pending', 'collection_requested'].includes(p.status))) {
        throw new BadRequestException('Mzigo wa oda hii umeshapokelewa ofisini au uko njiani. Urudishe kwa muuzaji kwanza, kisha ufute oda.');
      }
      const hadAllocation = await this.reverseOrderStockAllocation(m, orderId, admin?.id ?? null);
      // Legacy orders have no allocation row. Restore shared stock inside the
      // cancellation transaction; do not swallow failures after cancellation.
      if (!hadAllocation && o.productId) {
        await this.productsService.decreaseStock(
          Number(o.productId),
          -Number(o.quantity || 1),
          InventoryMovementReason.ORDER_CANCELLED,
          { referenceType: 'order', referenceId: orderId, userId: admin?.id, manager: m },
        );
      }
      await m.query(`UPDATE public."order" SET status = 'cancelled', "updatedAt" = now() WHERE id = $1`, [orderId]);
      for (const p of parcels) {
        // Out of every office and agent list: its shipment, pickup jobs and collection request close.
        if (p.shipmentId != null) {
          await m.query(`UPDATE public.shipment SET status = 'cancelled' WHERE id = $1 AND status::text IN ('pending', 'confirmed')`, [p.shipmentId]);
        }
        await m.query(`UPDATE public.parcel_pickup_task SET status = 'cancelled', "updatedAt" = now()
          WHERE "parcelId" = $1 AND status IN ('requested', 'claimed')`, [p.id]).catch(() => undefined);
        await m.query(`UPDATE public.parcel_collection SET status = 'cancelled' WHERE "parcelId" = $1 AND status::text IN ('requested', 'claimed')`,
          [p.id]).catch(() => undefined);
      }
      return { o, replay: false, parcels: parcels.length, hadAllocation };
    });

    if (!result.replay) {
      this.activityEvents.record({
        eventType: 'ORDER_CANCELLED', category: ActivityCategory.COMMERCE,
        actorId: admin?.id ?? null, actorType: 'admin',
        relatedUserId: result.o.sellerId ?? null, targetType: 'order', targetId: orderId,
        metadata: { reason: why, previousStatus: result.o.status, by: 'admin', parcels: result.parcels },
      });
    }
    return { message: `Oda #${orderId} imefutwa.`, orderId, status: OrderStatus.CANCELLED, replay: result.replay };
  }

  async adminChangeStatus(
    orderId: number,
    status: string,
    roleContext: RoleContext,
  ) {
    if (
      roleContext?.roleType !== AccountRoleType.ADMIN &&
      roleContext?.roleType !== AccountRoleType.MANAGER
    ) {
      throw new ForbiddenException('Admin only');
    }
    const order = await this.repo.findOne({ where: { id: orderId } });
    if (!order) throw new NotFoundException('Order not found');

    // Cancellation has inventory, payment and logistics side effects. It must
    // use cancel()/adminCancel(), never the generic status override, otherwise
    // stock allocations can remain deducted while the order appears cancelled.
    if (String(status).trim().toLowerCase() === OrderStatus.CANCELLED) {
      throw new BadRequestException(
        'Use the dedicated order cancellation workflow; direct status cancellation is not allowed.',
      );
    }

    await this.repo.update(orderId, { status: status as any });

    // If confirming — flag for payout (admin releases via Payouts page)
    if (status === 'confirmed' || status === 'delivered') {
      await this.repo
        .update(orderId, { escrowStatus: 'release_requested' as any })
        .catch(() => {});
    }
    return { message: `Order #${orderId} status changed to ${status}` };
  }

  // ── Find order by tracking number (for boda/personal old format) ─────────
  async findByTrackingNumber(trackingNumber: string) {
    const select = { id: true, trackingNumber: true, shippingMethod: true, status: true };
    let order = await this.repo.findOne({ where: { trackingNumber }, select });
    // Step 2: a parcel's waybill finds its order too. The old number is
    // always tried first, so it behaves exactly as before.
    const waybill = order ? null : normalizeWaybill(trackingNumber);
    if (waybill) {
      const rows: Array<{ orderId: number | null }> = await this.repo.manager.query(
        `SELECT "orderId" FROM public.parcel WHERE "waybillNumber" = $1 LIMIT 1`, [waybill],
      );
      if (rows[0]?.orderId) order = await this.repo.findOne({ where: { id: rows[0].orderId }, select });
    }
    if (!order)
      throw new NotFoundException(
        `Tracking number ${trackingNumber} not found`,
      );
    return {
      id: order.id,
      trackingNumber: order.trackingNumber,
      shippingMethod: order.shippingMethod,
    };
  }
}

/** A reseller's name shortened for a message: "Neema Mwakasege" -> "Neema M." (max 18 characters). */
export function shortResellerName(name: unknown): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'muuzaji wa kiungo';
  const short = parts.length > 1 ? `${parts[0]} ${parts[1][0].toUpperCase()}.` : parts[0];
  return short.length > 18 ? `${short.slice(0, 17).trimEnd()}…` : short;
}
