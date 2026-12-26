import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { Product } from '../../products/entities/products.entity';
import { ClassifiedInvoiceRequest } from '../../classifieds/entities/classified-invoice-request.entity';

export enum OrderStatus {
  PENDING_PAYMENT = 'pending_payment',
  PAID = 'paid',
  PREPARING = 'preparing',
  READY_PICKUP = 'ready_for_pickup',
  IN_TRANSIT = 'in_transit',
  DELIVERED = 'delivered',
  COMPLETED = 'completed',
  DISPUTED = 'disputed',
  CANCELLED = 'cancelled',
}

export enum PaymentStatus {
  PENDING = 'pending',
  // Cash-on-Delivery: the required upfront portion has been paid, the
  // remaining balance is still due at delivery. Distinct from PAID (which
  // means the FULL amount has been settled) — see CodCalculationService.
  UPFRONT_PAID = 'upfront_paid',
  PAID = 'paid',
  RELEASED = 'released',
  REFUNDED = 'refunded',
  FAILED = 'failed',
}

// How the buyer is paying — orthogonal to OrderSource (which describes
// WHERE the order was created, e.g. online checkout vs a seller's manual
// shipment). ONLINE means the full amount is charged upfront through the
// existing payment gateway flow, exactly as every order works today.
export enum OrderPaymentMethod {
  ONLINE = 'online',
  COD = 'cod',
  // Paid by the buyer straight to the seller's Lipa Namba (MARKETPLACE_PAYMENT_MODE
  // cod_lipa, migration 1792000000000). KenteXa never holds this money.
  LIPA_NAMBA = 'lipa_namba',
}

export enum EscrowStatus {
  HOLDING = 'holding',
  RELEASED = 'released',
  REFUNDED = 'refunded',
  DISPUTED = 'disputed',
}

export enum PayoutStatus {
  PENDING = 'pending',
  RELEASED = 'released',
  PAID = 'paid',
  REFUNDED = 'refunded',
}

export enum DeliveryMethod {
  DIRECT = 'direct',
  AGENT = 'agent',
}

export enum OrderSource {
  ONLINE = 'online', // normal checkout via KenteXa
  OFFLINE = 'offline', // entered manually by seller/agent for a walk-in/cash sale
  OFFLINE_INTERCITY = 'offline_intercity', // Super Agent counter parcel — TZS 1,000 tracking fee applies
  SELLER_SHIPMENT = 'seller_shipment', // seller ships their own offline sale via KenteXa network
  CLASSIFIED_INVOICE = 'classified_invoice', // created from a paid ClassifiedInvoiceRequest (classifieds.service.ts setShippingMethod())
}

@Entity()
export class Order {
  @PrimaryGeneratedColumn()
  id: number;

  // Walk-in registration retry identity. Nullable for every other Order and
  // historical row; the partial unique index is installed by migration.
  @Column({ type: 'uuid', nullable: true })
  offlineRequestKey: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  offlineRequestPayloadHash: string | null;

  @Column({ type: 'jsonb', nullable: true })
  offlineReceiptSnapshot: object | null;

  // I2G: the OperationalWorkspace that owns this order's commerce/sender
  // accounting (NOT the custody/hub workspace -- that is SuperAgent.workspaceId).
  // Stamped ONLY server-side from the authoritative RoleContext (or, for a
  // buyer-created order, from the Product's own stamped workspace) at creation;
  // NULL is a valid permanent legacy state (Personal/legacy Seller, hub-side
  // Class D orders, and any historical row whose ownership is not provable).
  // Never inferred from sellerId.
  @Column({ type: 'int', nullable: true })
  workspaceId: number | null;

  // ✅ Nullable — offline customers may not have a KenteXa account
  @ManyToOne(() => User, { eager: true, nullable: true, onDelete: 'SET NULL' })
  @JoinColumn()
  buyer: User | null;

  // ✅ Nullable — offline sales may not map to a catalog Product
  @ManyToOne(() => Product, {
    eager: true,
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn()
  product: Product | null;

  @Column({ type: 'int' })
  quantity: number;

  // ── Offline order support ───────────────────────────────────────────────
  @Column({ type: 'enum', enum: OrderSource, default: OrderSource.ONLINE })
  source: OrderSource;

  // Free-text product description, used when product is null (offline sale)
  @Column({ type: 'text', nullable: true })
  manualProductName: string | null;

  // Snapshot of the purchased product's brand at order-creation time — NOT
  // a live reference. Order.product itself IS a live relation, per the
  // Brand & Authorization Network spec: a historical order must stay
  // accurate even if the product's brandId is later changed or the Brand
  // row is edited. See src/brands/brands.module.ts.
  @Column({ type: 'int', nullable: true })
  brandId: number | null;

  @Column({ type: 'varchar', nullable: true })
  brandNameSnapshot: string | null;

  // ── Product identity snapshot (closes the "renamed/deleted product
  // silently rewrites order history" gap spec §16 called out) — resolved
  // once at order-creation from the already-loaded product, same posture
  // as brandNameSnapshot above. productNameSnapshot is the only one with
  // real read-side wiring today (MyOrders.js/SellerOrders.js prefer it
  // over the live order.product?.name); model/sku/variant have no
  // consuming UI yet — written now so a future feature never needs
  // another migration, same "snapshot now, wire display later" precedent
  // brandNameSnapshot itself already set. ──────────────────────────────
  @Column({ type: 'varchar', nullable: true })
  productNameSnapshot: string | null;

  @Column({ type: 'varchar', nullable: true })
  modelSnapshot: string | null;

  @Column({ type: 'varchar', nullable: true })
  skuSnapshot: string | null;

  @Column({ type: 'jsonb', nullable: true })
  variantAttributesSnapshot: Record<string, string> | null;

  // The office the buyer's shipping fee came from (owner 2026-11-09: "the exact shipping price
  // from the office price"): { fee, officeId, officeName, officeCity, officeAddress, phone,
  // offices, cheapest, at }. The seller's send form opens on this office at this price.
  // Null when no office priced the trip, or for same-city / seller-delivered orders.
  @Column({ type: 'jsonb', nullable: true })
  shippingQuote: Record<string, any> | null;

  // Buyer's name typed in by seller/agent, used when buyer is null
  @Column({ type: 'varchar', nullable: true })
  manualBuyerName: string | null;

  // Buyer's phone typed in by seller/agent, used when buyer is null
  @Column({ type: 'varchar', nullable: true })
  manualBuyerPhone: string | null;

  // Who created this offline order — seller's own User.id or the Super Agent's User.id
  @Column({ type: 'int', nullable: true })
  createdByUserId: number | null;

  // ── Amounts ──────────────────────────────────────────────────────────────
  @Column('decimal', { precision: 10, scale: 2, default: 0 })
  baseAmount: number;

  // Immutable unit cost at order creation. NULL remains intentional for legacy
  // orders or products without a recorded cost.
  @Column('decimal', { precision: 12, scale: 2, nullable: true })
  costPriceSnapshot: number | null;

  @Column({ type: 'varchar', nullable: true })
  recipientName: string | null;

  // Super Agent's physically-checked shipping fee (may differ from seller's estimate)
  @Column('decimal', { precision: 10, scale: 2, nullable: true })
  actualShippingFee: number | null;

  // Set when actual shipping fee was significantly higher than seller's estimate
  @Column({ type: 'boolean', default: false })
  shippingFeeFlagged: boolean;

  @Column({ type: 'text', nullable: true })
  shippingFeeNote: string | null;

  @Column('decimal', { precision: 10, scale: 2, default: 0 })
  deliveryFeeAmount: number;

  @Column('decimal', { precision: 10, scale: 2, default: 0 })
  totalAmount: number;

  @Column('decimal', { precision: 10, scale: 2, default: 0 })
  platformFeeAmount: number;

  @Column({ type: 'decimal', precision: 5, scale: 2, default: 10 })
  platformFeePercent: number;

  @Column('decimal', { precision: 10, scale: 2, default: 0 })
  agentCommissionAmount: number;

  @Column('decimal', { precision: 10, scale: 2, default: 0 })
  sellerAmount: number;

  // ── Status ────────────────────────────────────────────────────────────────
  @Column({
    type: 'enum',
    enum: OrderStatus,
    default: OrderStatus.PENDING_PAYMENT,
  })
  status: OrderStatus;

  @Column({ type: 'enum', enum: PaymentStatus, default: PaymentStatus.PENDING })
  paymentStatus: PaymentStatus;

  @Column({ type: 'enum', enum: EscrowStatus, nullable: true })
  escrowStatus: EscrowStatus | null;

  @Column({ type: 'varchar', nullable: true, default: 'pending' })
  payoutStatus: string | null;

  // ── Delivery ──────────────────────────────────────────────────────────────
  @Column({ type: 'text', nullable: true })
  deliveryAddress: string | null;

  @Column({ type: 'text', nullable: true })
  phone: string | null;

  @Column({ type: 'varchar', nullable: true, default: 'agent' })
  shippingMethod: string | null;

  @Column({ type: 'varchar', nullable: true })
  deliveryMethod: string | null;

  // ── Direct shipping proof ─────────────────────────────────────────────────
  @Column({ type: 'text', nullable: true })
  trackingNumber: string | null;

  // Set when this order was created from a paid classified invoice request
  // (classifieds.service.ts setShippingMethod()) — lets you trace back to
  // the originating ClassifiedInvoiceRequest row. Legacy plain int, kept
  // untouched (same reasoning TransportAssignment documents: synchronize:true
  // + no migrations means an existing int column can't safely be converted
  // into a hard FK if it might already hold orphaned data) — the real
  // relation below is the one new code should read/write.
  @Column({ type: 'int', nullable: true })
  classifiedInvoiceId: number | null;

  @ManyToOne(() => ClassifiedInvoiceRequest, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'classifiedInvoiceRequestId' })
  classifiedInvoiceRequest: ClassifiedInvoiceRequest | null;

  // Set once the buyer has left a seller review for this order (from either
  // orders.service.ts rateSellerForOrder() or store.service.ts
  // submitReview()) — previously written via an `as any` cast with no
  // matching column on either side, so it silently never persisted at all.
  @Column({ type: 'boolean', default: false })
  sellerRated: boolean;

  @Column({ type: 'text', nullable: true })
  courierName: string | null;

  @Column({ type: 'varchar', nullable: true })
  busCompany: string | null;

  @Column({ type: 'varchar', nullable: true })
  busTicketNumber: string | null;

  @Column({ type: 'varchar', nullable: true })
  externalTrackingRef: string | null;

  // ── Manual order Super Agent shipping fee — collected as CASH at the moment
  // the Super Agent physically receives the parcel, never estimated upfront.
  // This is NOT part of totalAmount/sellerAmount — it's a separate cash
  // transaction between the seller and the Super Agent, recorded for the
  // agent's own earnings ledger. KenteXa never touches this money.
  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  shippingFeeCollected: number | null;

  @Column({ type: 'int', nullable: true })
  shippingFeeCollectedByAgentId: number | null;

  @Column({ type: 'timestamp', nullable: true })
  shippingFeeCollectedAt: Date | null;

  // ── Cash on Delivery ─────────────────────────────────────────────────────
  // Mirrors the shippingFeeCollected* trio above exactly, but for the
  // PRODUCT-PRICE balance rather than the shipping fee — the same
  // "physically collected, recorded after the fact" pattern, extended to
  // cover the whole COD transaction. See CodCalculationService for how
  // codUpfrontAmount/codRemainingBalance are computed at order creation.
  @Column({ type: 'enum', enum: OrderPaymentMethod, default: OrderPaymentMethod.ONLINE })
  paymentMethod: OrderPaymentMethod;

  // Marketplace payment mode the order was created under (migration
  // 1792000000000): 'cod_lipa' = the buyer pays the seller directly (COD by
  // hand, or the seller's Lipa Namba); KenteXa holds no money, so no escrow,
  // release or payout ever applies. NULL for every order created before it.
  @Column({ type: 'varchar', length: 20, nullable: true })
  paymentMode: string | null;

  // Buyer region = seller region, decided by the server at order creation
  // (cod_lipa orders only; NULL for older orders).
  @Column({ type: 'boolean', nullable: true })
  sameCity: boolean | null;

  // Lipa Namba proof (migration 1792500000000): the buyer's payment screenshot,
  // optional payment reference, and when they confirmed. A Lipa Namba order is
  // created only at that moment, so all three are set together; NULL otherwise.
  // lipaProofUrl holds the private screenshot reference "<publicId>.<format>",
  // never a public link; viewers get a signed link (orders/lipa-proof.ts).
  @Column({ type: 'text', nullable: true })
  lipaProofUrl: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  lipaReference: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  lipaConfirmedAt: Date | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  codUpfrontAmount: number | null;

  @Column({ type: 'decimal', precision: 12, scale: 2, nullable: true })
  codRemainingBalance: number | null;

  @Column({ type: 'boolean', default: false })
  codBalanceCollected: boolean;

  @Column({ type: 'int', nullable: true })
  codBalanceCollectedByAgentId: number | null;

  // Local Agent profile ID; the older codBalanceCollectedByAgentId is a
  // Super Agent hub ID and must never be overloaded with another ID space.
  @Column({ type: 'int', nullable: true })
  codBalanceCollectedByLocalAgentId: number | null;

  @Column({ type: 'timestamp', nullable: true })
  codBalanceCollectedAt: Date | null;

  // Buyer's acceptance of the COD payment schedule shown at checkout —
  // set once, at order creation, alongside the seller's own product-level
  // codEnabled permission that was checked at the same moment. Preserves
  // the terms the buyer actually agreed to even if the seller later
  // changes their product's COD setting.
  @Column({ type: 'timestamp', nullable: true })
  codTermsAcceptedAt: Date | null;

  // ── Seller collection request ─────────────────────────────────────────────
  // When the seller is in a rural area and can't bring the parcel to the hub
  // themselves, they request a local agent to collect it. The collection fee
  // is added to the buyer's total — seller is not penalised for location.
  @Column({ type: 'boolean', default: false })
  needsCollection: boolean; // true = seller requested agent pickup

  @Column({ type: 'text', nullable: true })
  sellerPickupAddress: string | null; // exact address for collection

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  collectionFee: number | null; // added to totalAmount when needsCollection=true

  @Column({ type: 'boolean', default: false })
  isRuralCollection: boolean; // flags rural rate (up to TZS 5,000)

  @Column({ type: 'text', nullable: true })
  shipmentProofUrl: string | null;

  @Column({ type: 'text', nullable: true })
  shippingReceiptImage: string | null;

  @Column({ type: 'text', nullable: true })
  shippingProductImage: string | null;

  @Column({ type: 'text', nullable: true })
  shippingNote: string | null;

  @Column({ type: 'timestamp', nullable: true })
  shippedAt: Date | null;

  // ── Agent tracking ────────────────────────────────────────────────────────
  @Column({ type: 'varchar', nullable: true })
  agentId: string | null;

  @Column({ type: 'text', nullable: true })
  agentNote: string | null;

  @Column({ type: 'timestamp', nullable: true })
  agentReceivedAt: Date | null;

  // ── Delivery confirmation ─────────────────────────────────────────────────
  @Column({ type: 'timestamp', nullable: true })
  deliveredAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  fundsReleasedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  autoConfirmAt: Date | null;

  // Auto-release deadline — set when order is marked delivered
  // Local orders: deliveredAt + 3 days
  // Intercity orders: deliveredAt + 5 days
  // Cron at 8am checks this and releases escrow if buyer hasn't confirmed
  @Column({ type: 'timestamp', nullable: true })
  autoReleaseAt: Date | null;

  // Offline tracking fee (TZS 1,000) — charged after parcel creation
  // null = not applicable (online order, fee collected through escrow)
  // false = fee owed but not yet paid (tracking locked)
  // true = fee paid, full tracking activated
  @Column({ type: 'boolean', nullable: true })
  platformFeePaid: boolean | null;

  // ── "Uza tena" (resell), owner 2026-11-09, migration 1795800000000 ──────────
  // The order is the supplier's own order (its product, its seller). When it came through a
  // reseller's offer it also carries who resold it and the amounts fixed at order time:
  // the buyer paid resaleUnitPrice, the supplier keeps supplierUnitPrice, and owes the
  // reseller resellerProfit = (resaleUnitPrice - supplierUnitPrice) x quantity after delivery.
  @Column({ type: 'int', nullable: true })
  resaleOfferId: number | null;

  // Where the buyer of a resale order came from: 'status' (WhatsApp Status) or 'share' (owner 2026-11-10).
  @Column({ type: 'varchar', length: 12, nullable: true })
  resaleSource: string | null;

  @Column({ type: 'int', nullable: true })
  resellerUserId: number | null;

  @Column('decimal', { precision: 10, scale: 2, nullable: true })
  resaleUnitPrice: number | null;

  @Column('decimal', { precision: 10, scale: 2, nullable: true })
  supplierUnitPrice: number | null;

  @Column('decimal', { precision: 10, scale: 2, nullable: true })
  resellerProfit: number | null;

  // The profit record: the supplier paid (with its mobile money reference), the reseller confirmed or disputed.
  @Column({ type: 'timestamptz', nullable: true })
  resellerPaidAt: Date | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  resellerPaidRef: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  resellerConfirmedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  resellerDisputedAt: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  resellerDisputeNote: string | null;

  // ── Dispute ───────────────────────────────────────────────────────────────
  @Column({ type: 'text', nullable: true })
  disputeReason: string | null;

  @Column({ type: 'text', nullable: true })
  disputeImage: string | null;

  @Column({ type: 'text', nullable: true })
  disputeResolution: string | null;

  @Column({ type: 'timestamp', nullable: true })
  disputedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  disputeOpenedAt: Date | null;

  // ── Invoice ───────────────────────────────────────────────────────────────
  @Column({ type: 'varchar', nullable: true })
  invoiceNumber: string | null;

  // ── Seller ───────────────────────────────────────────────────────────────
  @ManyToOne(() => User, { eager: true, nullable: true, onDelete: 'SET NULL' })
  @JoinColumn()
  seller: User | null;

  // Which specific CommerceProfile (personal vs a specific business) the
  // seller was operating as when this order was placed against their
  // product/listing — plain nullable id (not a relation), same additive
  // pattern as Product/Classified.commerceProfileId. Null on orders placed
  // before this column existed, or where the underlying product itself has
  // no commerceProfileId — those keep resolving to the seller's business
  // identity as before. An account running two separate businesses has no
  // other way to tell which one a given order belongs to.
  @Column({ type: 'int', nullable: true })
  commerceProfileId: number | null;

  // ── Buyer Confirmation Token (magic link — no login needed) ─────────────
  // Generated when seller marks order as DELIVERED
  // Sent to buyer via WhatsApp as a one-click confirmation link
  // Works for ALL order types: online, offline, manual, invoice, walk-in
  @Column({ type: 'varchar', nullable: true, unique: true })
  confirmationToken: string | null;

  @Column({ type: 'timestamp', nullable: true })
  confirmationTokenExpiry: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  buyerConfirmedAt: Date | null;

  @Column({ type: 'boolean', default: false })
  autoConfirmed: boolean; // true = confirmed by cron, not buyer

  // ── Review / Rating ───────────────────────────────────────────────────────
  @Column({ type: 'int', nullable: true })
  buyerRating: number | null; // 1-5 stars

  @Column({ type: 'text', nullable: true })
  buyerReview: string | null; // optional text review

  @Column({ type: 'timestamp', nullable: true })
  reviewedAt: Date | null;

  // Super Agent (hub) and Transport Provider ratings — collected in the same
  // buyer-confirmation step as the seller rating, when a real Parcel/
  // TransportAssignment links this order to one of them.
  @Column({ type: 'int', nullable: true })
  superAgentRating: number | null; // 1-5 stars

  @Column({ type: 'text', nullable: true })
  superAgentReview: string | null;

  @Column({ type: 'int', nullable: true })
  transportRating: number | null; // 1-5 stars

  @Column({ type: 'text', nullable: true })
  transportReview: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
