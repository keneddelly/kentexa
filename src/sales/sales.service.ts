import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { agentHoldsDelivery, recordSellerCodReceived } from '../orders/order-delivery-sync';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, Between, MoreThanOrEqual, IsNull } from 'typeorm';
import { Sale, SaleChannel, SalePaymentMethod, SaleStatus } from './entities/sale.entity';
import { SaleItem } from './entities/sale-item.entity';
import { Product } from '../products/entities/products.entity';
import { Order, OrderSource, OrderStatus, PaymentStatus } from '../orders/entities/order.entity';
import { User } from '../users/entities/user.entity';
import { CreateSaleDto } from './dto/create-sale.dto';
import { SellerScope, assertResourceInBusinessScope, workspacePartition } from '../business/seller-scope.service';
import { ownershipFlag } from '../ownership/ownership-feature-flags.service';
import { InventoryService } from '../inventory/inventory.service';
import { InventoryMovementReason } from '../inventory/entities/inventory-movement.entity';
import { InvoicesService } from '../invoices/invoices.service';
import { lockPosCashierShift } from './pos-shift-lock';
import { SmsService } from '../sms/sms.service';
import { GrowthInviteService, InviteContext } from '../sms/growth-invite.service';
import { COD_MESSAGES } from '../super-agents/cod-sms';

/** POS part 1 (owner 2026-10-27): what the till may send for an offline, split or credit sale. */
export const POS_MESSAGES = {
  notReady: 'Huduma hii ya POS bado haijawashwa. Jaribu tena baadaye.',
  badPayments: 'Kila njia ya kulipa iwe na kiasi kikubwa kuliko sifuri.',
  creditNeedsCustomer: 'Deni linahitaji jina na simu ya mteja.',
  creditFullyPaid: 'Amelipa yote: hakuna deni.',
  overpaidCredit: 'Kiasi kilicholipwa hakiwezi kuzidi jumla kwa mauzo ya deni.',
  badSoldAt: 'Muda wa mauzo si sahihi.',
} as const;
const PAY_METHODS = Object.values(SalePaymentMethod) as string[];
const CLIENT_SALE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * A split payment, checked: each part a known method and a positive amount. The sale's
 * paymentMethod is the largest part; amountPaid is the sum. Null when none was sent.
 */
const MAX_SALE_AMOUNT = 9_999_999_999.99;
// Convert decimal currency to integer cents without losing half-cent ties to
// binary floating-point representation (for example, 10.005 * 100).
const toCents = (amount: number): number => {
  const scaled = amount * 100;
  return Math.round(scaled + Number.EPSILON * Math.abs(scaled));
};

export function normalizePayments(raw: unknown): { method: string; amount: number; reference: string | null }[] | null {
  if (raw == null) return null;
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 6) throw new BadRequestException(POS_MESSAGES.badPayments);
  const normalized = raw.map((p: any) => {
    const method = String(p?.method || '');
    const rawAmount = Number(p?.amount);
    if (!PAY_METHODS.includes(method) || !Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > MAX_SALE_AMOUNT) {
      throw new BadRequestException(POS_MESSAGES.badPayments);
    }
    const amountCents = toCents(rawAmount);
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MAX_SALE_AMOUNT * 100) {
      throw new BadRequestException(POS_MESSAGES.badPayments);
    }
    const amount = amountCents / 100;
    const reference = typeof p?.reference === 'string' && p.reference.trim() ? p.reference.trim().slice(0, 60) : null;
    return { method, amount, reference };
  });
  const totalCents = normalized.reduce((sum, part) => sum + toCents(part.amount), 0);
  // Sum in integer cents so split tenders cannot drift through floating-point addition.
  if (!Number.isSafeInteger(totalCents) || totalCents > MAX_SALE_AMOUNT * 100) {
    throw new BadRequestException(POS_MESSAGES.badPayments);
  }
  return normalized;
}

@Injectable()
export class SalesService {
  private posReady = false;
  private posCheckedAt = 0;

  constructor(
    @InjectRepository(Sale) private saleRepo: Repository<Sale>,
    @InjectRepository(SaleItem) private saleItemRepo: Repository<SaleItem>,
    @InjectRepository(Product) private productRepo: Repository<Product>,
    @InjectRepository(Order) private orderRepo: Repository<Order>,
    @InjectRepository(User) private userRepo: Repository<User>,
    private dataSource: DataSource,
    private inventory: InventoryService,
    private invoices: InvoicesService,
    private smsService: SmsService,
    private growthInvite: GrowthInviteService,
  ) {}

  // The whole multi-item sale is one DB transaction: build every SaleItem
  // (snapshotting name/sku/price), save the Sale (cascades the items), then
  // adjust stock for each item through InventoryService using THIS
  // transaction's manager — so if item 3 of 5 fails (insufficient stock),
  // nothing about the sale persists, not a partially-completed one.
  /** I2G: repository WHERE fragment partitioning Sales by the acting workspace (flag SALE_WORKSPACE_ENFORCE). */
  private saleWs(scope?: SellerScope): Record<string, unknown> {
    if (!scope || scope.delegated || !ownershipFlag('SALE_WORKSPACE_ENFORCE')) return {};
    return { workspaceId: scope.workspaceId != null ? scope.workspaceId : IsNull() };
  }

  /** The POS columns (clientSaleId, soldAt, payments, creditSale) exist once migration 1793600000000 ran. */
  async isPosReady(): Promise<boolean> {
    if (!this.posReady && Date.now() - this.posCheckedAt > 60_000) {
      this.posCheckedAt = Date.now();
      try {
        const [row] = await this.dataSource.query(`SELECT EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sale' AND column_name = 'clientSaleId') AS ok`);
        this.posReady = Boolean(row?.ok);
      } catch { this.posReady = false; }
    }
    return this.posReady;
  }

  /** A sale this till already sent (same clientSaleId): recorded once, never twice.
   * Keep the idempotency lookup inside the same business partition as sale reads;
   * a replay from one workspace must never return another workspace's sale.
   */
  private async findClientSale(sellerId: number, clientSaleId: string, scope?: SellerScope): Promise<Sale | null> {
    const partition = this.saleWs(scope);
    const workspaceScoped = Object.prototype.hasOwnProperty.call(partition, 'workspaceId');
    const toShipReady = await this.isToShipReady();
    const toShipSelect = toShipReady ? ', "toShip"' : ', false AS "toShip"';
    const [row] = await this.dataSource.query(
      workspaceScoped
        ? `SELECT id, "creditSale"${toShipSelect} FROM public.sale
             WHERE "sellerId" = $1 AND "clientSaleId" = $2
               AND "workspaceId" IS NOT DISTINCT FROM $3::int`
        : `SELECT id, "creditSale"${toShipSelect} FROM public.sale WHERE "sellerId" = $1 AND "clientSaleId" = $2`,
      workspaceScoped ? [sellerId, clientSaleId, scope?.workspaceId ?? null] : [sellerId, clientSaleId],
    );
    if (!row) return null;
    const sale = await this.saleRepo.findOne({ where: { id: Number(row.id), ...partition } });
    if (sale) {
      (sale as any).creditSale = Boolean(row.creditSale);
      (sale as any).toShip = Boolean(row.toShip);
      (sale as any).__toShipReady = toShipReady;
    }
    return sale;
  }

  /**
   * A lost-response retry may outlive the cashier PIN that authorized the original
   * offline sale. Skip a fresh PIN challenge only when this exact clientSaleId is
   * already committed in the same seller/workspace and its immutable cashier
   * attribution matches the cashier named by the retry. createSale() still performs
   * the complete payload comparison before returning the existing sale.
   */
  async isCashierReplay(
    sellerId: number,
    clientSaleId: unknown,
    cashierId: number,
    scope?: SellerScope,
  ): Promise<boolean> {
    if (typeof clientSaleId !== 'string' || !CLIENT_SALE_ID.test(clientSaleId) ||
        !Number.isSafeInteger(cashierId) || cashierId <= 0 || !(await this.isPosReady())) return false;
    const partition = this.saleWs(scope);
    const workspaceScoped = Object.prototype.hasOwnProperty.call(partition, 'workspaceId');
    try {
      const [row] = await this.dataSource.query(
        workspaceScoped
          ? `SELECT COALESCE("cashierUserId", "createdByUserId") AS "cashierUserId"
               FROM public.sale
              WHERE "sellerId" = $1::int AND "clientSaleId" = $2
                AND channel = 'local_pos'
                AND "workspaceId" IS NOT DISTINCT FROM $3::int`
          : `SELECT COALESCE("cashierUserId", "createdByUserId") AS "cashierUserId"
               FROM public.sale WHERE "sellerId" = $1::int AND "clientSaleId" = $2
                 AND channel = 'local_pos'`,
        workspaceScoped
          ? [sellerId, clientSaleId.toLowerCase(), scope?.workspaceId ?? null]
          : [sellerId, clientSaleId.toLowerCase()],
      );
      return Number(row?.cashierUserId) === cashierId;
    } catch {
      // Missing/old schema or lookup failure must never weaken PIN verification.
      return false;
    }
  }

  /** Compare a replay against the persisted checkout, not merely its UUID. */
  private sameClientSalePayload(
    existing: Sale,
    dto: CreateSaleDto,
    payments: ReturnType<typeof normalizePayments>,
    soldAt: Date | null,
    credit: boolean,
  ): boolean {
    const cents = (value: unknown) => toCents(Number(value ?? 0));
    const sameTime = (a: unknown, b: Date | null) => {
      if (a == null || b == null) return a == null && b == null;
      const parsed = a instanceof Date ? a : new Date(String(a));
      return !Number.isNaN(parsed.getTime()) && parsed.getTime() === b.getTime();
    };
    const savedItems = (existing.items || []).map((item: any) => ({
      productId: Number(item.productId ?? item.product?.id),
      quantity: Number(item.quantity),
      unitPrice: cents(item.unitPrice),
      lineDiscount: cents(item.lineDiscount),
    }));
    const requestedItems = (dto.items || []).map((item) => ({
      productId: Number(item.productId),
      quantity: Number(item.quantity),
      // When price is omitted, it was the product's server-side price at the
      // original checkout; the stored snapshot remains authoritative on replay.
      unitPrice: item.unitPrice == null ? null : cents(item.unitPrice),
      lineDiscount: cents(item.lineDiscount),
    }));
    // Treat duplicate product lines as a multiset. A missing unit price is a
    // wildcard for the persisted snapshot, so sorting by price can pair the
    // wrong duplicate line and reject an otherwise identical retry.
    if (savedItems.length !== requestedItems.length) return false;
    const unmatched = [...savedItems];
    for (const requested of requestedItems) {
      const match = unmatched.findIndex((item) =>
        item.productId === requested.productId &&
        item.quantity === requested.quantity &&
        item.lineDiscount === requested.lineDiscount &&
        (requested.unitPrice == null || item.unitPrice === requested.unitPrice));
      if (match < 0) return false;
      unmatched.splice(match, 1);
    }
    const savedPayments = Array.isArray((existing as any).payments)
      ? (existing as any).payments.filter((part: any) => part?.kind !== 'balance_collection')
      : null;
    const normalizeTender = (parts: any[] | null) => (parts || []).map((part) => ({
      method: String(part.method), amount: cents(part.amount), reference: part.reference || null,
    }));
    const requestedPayments = normalizeTender(payments);
    const persistedPayments = normalizeTender(savedPayments);
    const expectedSubtotal = savedItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    const expectedDiscount = cents(dto.discountAmount) +
      requestedItems.reduce((sum, item) => sum + item.lineDiscount, 0);
    const expectedTotal = expectedSubtotal - expectedDiscount;
    const requestedLocation = Number(dto.stockLocationId || 0);
    const locationMatches = (existing.items || []).every((item: any) =>
      Number(item.stockLocationId || 0) === requestedLocation);
    return existing.channel === dto.channel &&
      sameTime(existing.soldAt, soldAt) &&
      cents(existing.amountPaid) === cents(dto.amountPaid) &&
      existing.paymentMethod === dto.paymentMethod &&
      cents(existing.subtotal) === expectedSubtotal &&
      cents(existing.discountAmount) === expectedDiscount &&
      cents(existing.total) === expectedTotal &&
      Boolean((existing as any).isCod) === Boolean(dto.isCod) &&
      Boolean((existing as any).creditSale) === credit &&
      Number(existing.customerId || 0) === Number(dto.customerId || 0) &&
      String(existing.customerName || '') === String(dto.customerName || '') &&
      String(existing.customerPhone || '') === String(dto.customerPhone || '') &&
      locationMatches &&
      JSON.stringify(persistedPayments) === JSON.stringify(requestedPayments) &&
      // The shipping intent is monotonic: a retry may complete a previously
      // interrupted false→true mark, but may not silently erase an existing mark.
      (!(existing as any).__toShipReady ||
        !Boolean((existing as any).toShip) || Boolean(dto.toShip && !dto.isCod));
  }

  /** Complete the optional POS shipping mark on replay as well as first commit. */
  private async ensureToShipMarked(sale: Sale, dto: CreateSaleDto): Promise<void> {
    if (!dto.toShip || sale.isCod || !(await this.isToShipReady())) return;
    try {
      await this.dataSource.query(
        `UPDATE public.sale SET "toShip" = true
          WHERE id = $1::int AND "toShip" IS DISTINCT FROM true`,
        [sale.id],
      );
      (sale as any).toShip = true;
    } catch {
      // A later idempotent retry can safely complete this one-way side effect.
    }
  }

  async createSale(
    sellerId: number,
    cashierId: number,
    dto: CreateSaleDto,
    scope?: SellerScope,
  ): Promise<Sale> {
    if (dto.channel !== SaleChannel.LOCAL_POS && dto.channel !== SaleChannel.MANUAL) {
      throw new BadRequestException('Unsupported sale channel');
    }

    // POS part 1: offline id, split payment, credit ("Deni"), the real time of an offline sale.
    const clientSaleIdProvided = dto.clientSaleId != null && String(dto.clientSaleId).trim() !== '';
    if (clientSaleIdProvided &&
        (typeof dto.clientSaleId !== 'string' || !CLIENT_SALE_ID.test(dto.clientSaleId))) {
      throw new BadRequestException('Kitambulisho cha mauzo ya POS si sahihi.');
    }
    const clientSaleId = clientSaleIdProvided ? dto.clientSaleId!.toLowerCase() : null;
    if (dto.soldAt && !clientSaleId) {
      throw new BadRequestException('Mauzo ya nje ya mtandao yanahitaji kitambulisho cha kipekee cha POS.');
    }
    if ((clientSaleId || dto.soldAt) && dto.channel !== SaleChannel.LOCAL_POS) {
      throw new BadRequestException('Kitambulisho na muda wa mauzo ya POS vinatumika kwa mauzo ya POS pekee.');
    }
    const payments = normalizePayments(dto.payments);
    const credit = !!dto.credit;
    let soldAt: Date | null = null;
    if (dto.soldAt) {
      soldAt = new Date(dto.soldAt);
      const now = Date.now();
      if (Number.isNaN(soldAt.getTime()) || soldAt.getTime() > now + 5 * 60_000 || soldAt.getTime() < now - 30 * 86_400_000) {
        throw new BadRequestException(POS_MESSAGES.badSoldAt);
      }
    }
    const posReady = await this.isPosReady();
    if (credit && !posReady) throw new BadRequestException(POS_MESSAGES.notReady);
    if (payments) {
      dto.amountPaid = payments.reduce((sum, payment) => sum + toCents(payment.amount), 0) / 100;
      dto.paymentMethod = [...payments].sort((a, b) => b.amount - a.amount)[0].method as SalePaymentMethod;
    }
    if (clientSaleId && posReady) {
      const existing = await this.findClientSale(sellerId, clientSaleId, scope);
      if (existing) {
        if (!this.sameClientSalePayload(existing, dto, payments, soldAt, credit)) {
          throw new BadRequestException('Kitambulisho hiki cha mauzo ya POS tayari kimetumika kwa maudhui tofauti.');
        }
        await this.ensureToShipMarked(existing, dto);
        return existing;
      }
    }
    if (credit) {
      if (dto.isCod) throw new BadRequestException(POS_MESSAGES.badPayments);
      if (!dto.customerName?.trim() || !dto.customerPhone?.trim()) throw new BadRequestException(POS_MESSAGES.creditNeedsCustomer);
    }
    // A sale made offline already happened: stock it sold beyond the recorded count goes to zero.
    const offline = !!(clientSaleId && soldAt);

    let saved: Sale;
    const depletedProductIds = new Set<number>();
    try {
    saved = await this.dataSource.transaction(async (manager) => {
      // Serialize local POS sale commits with cashier shift closing. The lock key
      // is intentionally seller + cashier (not workspace): one cashier's drawer
      // must have a single ordered boundary even if they switch business scope.
      // A sale that gets this lock first commits before closeShift calculates the
      // drawer; a close that gets it first commits before a later sale can proceed.
      if (dto.channel === SaleChannel.LOCAL_POS) {
        await lockPosCashierShift(manager, sellerId, cashierId);
        // A cashier may continue using POS without shifts in legacy shops,
        // but once a shift has been opened and closed, later sales must wait
        // for a new shift. Otherwise they would be absent from the closed
        // drawer snapshot even though the sale itself was accepted.
        const [shiftTable] = await manager.query(
          `SELECT to_regclass('public.pos_shift') IS NOT NULL AS ok`,
        );
        if (shiftTable?.ok) {
          const [latestShift] = await manager.query(
            `SELECT id, status FROM public.pos_shift
              WHERE "sellerId" = $1::int
                AND "openedByUserId" = $2::int
                AND "workspaceId" IS NOT DISTINCT FROM $3::int
              ORDER BY id DESC LIMIT 1 FOR UPDATE`,
            [sellerId, cashierId, scope?.workspaceId ?? null],
          );
          if (latestShift?.status === 'closed') {
            throw new BadRequestException('Cashier shift is closed. Open a new shift before recording another POS sale.');
          }
        }
      }
      const productRepo = manager.getRepository(Product);
      const saleRepo = manager.getRepository(Sale);

      let subtotalCents = 0;
      const items: SaleItem[] = [];
      // A team member (cashier) sells for the owner's business: the sale belongs to the business
      // the products belong to, so the owner sees it in that business (owner 2026-11-03).
      const productWorkspaces = new Set<number | null>();
      for (const line of dto.items) {
        const product = await productRepo.findOne({
          where: { id: line.productId },
          relations: { seller: true },
        });
        if (!product) throw new NotFoundException(`Product ${line.productId} not found`);
        if (product.seller?.id !== sellerId) {
          throw new ForbiddenException(`Product ${line.productId} is not yours to sell`);
        }
        // I2G: same-owner Business A can never sell Business B's product (and a legacy Seller never a Business's).
        assertResourceInBusinessScope(scope, (product as any).workspaceId);
        productWorkspaces.add((product as any).workspaceId ?? null);
        if (dto.channel === SaleChannel.LOCAL_POS && !product.availableInStore) {
          throw new BadRequestException(`"${product.name}" is not available for local shop sale`);
        }

        const rawUnitPrice = line.unitPrice ?? Number(product.displayPrice);
        const rawLineDiscount = line.lineDiscount ?? 0;
        if (!Number.isFinite(rawUnitPrice) || rawUnitPrice < 0 || rawUnitPrice > MAX_SALE_AMOUNT ||
            !Number.isFinite(rawLineDiscount) || rawLineDiscount < 0 || rawLineDiscount > MAX_SALE_AMOUNT ||
            !Number.isSafeInteger(line.quantity) || line.quantity < 1) {
          throw new BadRequestException('Invalid sale price, quantity or discount.');
        }
        const unitPriceCents = toCents(rawUnitPrice);
        const lineDiscountCents = toCents(rawLineDiscount);
        const grossLineCents = Math.round(unitPriceCents * line.quantity);
        if (!Number.isSafeInteger(grossLineCents) || grossLineCents > MAX_SALE_AMOUNT * 100 ||
            lineDiscountCents > grossLineCents) {
          throw new BadRequestException('Line discount cannot exceed the line value.');
        }
        const lineTotalCents = grossLineCents - lineDiscountCents;
        subtotalCents += grossLineCents;
        if (!Number.isSafeInteger(subtotalCents) || subtotalCents > MAX_SALE_AMOUNT * 100) {
          throw new BadRequestException('Sale total exceeds the supported amount.');
        }
        const unitPrice = unitPriceCents / 100;
        const lineDiscount = lineDiscountCents / 100;
        const lineTotal = lineTotalCents / 100;

        const item = manager.getRepository(SaleItem).create({
          product,
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          quantity: line.quantity,
          unitPrice,
          lineDiscount,
          lineTotal,
          costPriceSnapshot: product.costPrice == null ? null : Number(product.costPrice),
        });
        items.push(item);
      }

      const orderDiscount = dto.discountAmount ?? 0;
      if (!Number.isFinite(orderDiscount) || orderDiscount < 0 || orderDiscount > MAX_SALE_AMOUNT) {
        throw new BadRequestException('Invalid sale discount.');
      }
      const lineDiscountCents = items.reduce((sum, item) => sum + toCents(Number(item.lineDiscount || 0)), 0);
      const discountCents = toCents(orderDiscount) + lineDiscountCents;
      const totalCents = subtotalCents - discountCents;
      if (!Number.isSafeInteger(discountCents) || discountCents < 0 || totalCents < 0 ||
          totalCents > MAX_SALE_AMOUNT * 100) {
        throw new BadRequestException('Discount exceeds sale total or supported amount.');
      }
      const subtotal = subtotalCents / 100;
      const discountAmount = discountCents / 100;
      const total = totalCents / 100;
      if (!Number.isFinite(dto.amountPaid) || dto.amountPaid < 0 || dto.amountPaid > MAX_SALE_AMOUNT) {
        throw new BadRequestException('Invalid amount paid.');
      }
      dto.amountPaid = toCents(dto.amountPaid) / 100;

      // Cash on Delivery is the ONE explicit escape hatch from "paid in
      // full at creation" — everything else still enforces amountPaid >=
      // total exactly as before, so a plain shortfall on a non-COD sale
      // remains a rejected request, not a silent hole in this check.
      if (credit) {
        if (dto.amountPaid > total) throw new BadRequestException(POS_MESSAGES.overpaidCredit);
        if (dto.amountPaid >= total) throw new BadRequestException(POS_MESSAGES.creditFullyPaid);
      } else if (dto.isCod) {
        if (!dto.customerPhone) {
          throw new BadRequestException('customerPhone is required for a COD sale — someone has to pay the balance later');
        }
        if (dto.amountPaid > total) {
          throw new BadRequestException('Amount paid cannot exceed the total for a COD sale');
        }
        // A COD sale must leave a balance to pay on delivery. A full payment is
        // cash or mobile money, never COD (owner, 2026-10-22).
        if (dto.amountPaid >= total) throw new BadRequestException(COD_MESSAGES.fullyPaid);
      } else if (dto.amountPaid < total) {
        throw new BadRequestException(
          `Amount paid (${dto.amountPaid}) is less than the total due (${total})`,
        );
      }
      const balanceDue = dto.isCod || credit ? parseFloat((total - dto.amountPaid).toFixed(2)) : 0;

      const receiptNumber = await this.invoices.generateReceiptNumber();

      const sale = saleRepo.create({
        sellerId,
        // I2G creation authority: the acting Business workspace from the authenticated RoleContext
        // (never the payload); NULL for legacy/Personal contexts. A delegated team member's sale takes
        // the one workspace its products belong to (server data, never the payload).
        workspaceId: ownershipFlag('ORDER_WORKSPACE_STAMP')
          ? (scope?.workspaceId ?? (scope?.delegated && productWorkspaces.size === 1 ? [...productWorkspaces][0] : null))
          : null,
        channel: dto.channel,
        receiptNumber,
        customerId: dto.customerId || null,
        customerName: dto.customerName || null,
        customerPhone: dto.customerPhone || null,
        items,
        subtotal,
        discountAmount,
        total,
        paymentMethod: dto.paymentMethod,
        amountPaid: dto.amountPaid,
        changeDue: dto.isCod || credit ? 0 : toCents(dto.amountPaid - total) / 100,
        isCod: !!dto.isCod,
        balanceDue,
        status: SaleStatus.COMPLETED,
        createdByUserId: cashierId,
      });
      const saved = await saleRepo.save(sale);
      if (posReady && (clientSaleId || soldAt || payments || credit)) {
        await manager.query(
          `UPDATE public.sale SET "clientSaleId" = $2, "soldAt" = $3, payments = $4::jsonb, "creditSale" = $5 WHERE id = $1`,
          [saved.id, clientSaleId, soldAt, payments ? JSON.stringify(payments) : null, credit]);
      }

      const reason =
        dto.channel === SaleChannel.LOCAL_POS
          ? InventoryMovementReason.LOCAL_POS
          : InventoryMovementReason.MANUAL;
      for (const item of saved.items) {
        // Keep lightweight legacy test doubles and older injected adapters compatible;
        // the production InventoryService exposes the transaction-aware helper.
        // Gate E: active location-managed products must sell from an explicitly
        // selected POS stock location. Prepared/unconfigured products retain the
        // legacy shared-stock path; suspended configurations fail closed.
        const productWorkspaceId = Number((item.product as any)?.workspaceId ?? (scope?.workspaceId ?? 0));
        const [stockConfiguration] = await manager.query(
          `SELECT status, "workspaceId" AS "workspaceId", "onlineFulfilmentLocationId"
             FROM public.pos_product_stock_configuration
            WHERE "productId" = $1::int
            FOR UPDATE`,
          [item.productId],
        );
        if (stockConfiguration?.status === 'active') {
          const workspaceId = Number(stockConfiguration.workspaceId);
          const stockLocationId = Number(dto.stockLocationId);
          if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0 ||
              !Number.isSafeInteger(stockLocationId) || stockLocationId <= 0 ||
              (scope?.workspaceId != null && Number(scope.workspaceId) !== workspaceId) ||
              (productWorkspaceId > 0 && productWorkspaceId !== workspaceId)) {
            throw new BadRequestException('Choose a valid active POS stock location for this product.');
          }
          if (typeof this.inventory.adjustStockAtLocationWithMovement !== 'function') {
            throw new BadRequestException('Location-aware POS stock is not available; sale was not recorded.');
          }
          const adjustment = await this.inventory.adjustStockAtLocationWithMovement(
            item.productId!, -item.quantity, reason, stockLocationId, workspaceId, {
              referenceType: 'sale',
              referenceId: saved.id,
              userId: cashierId,
              manager,
              allowAnyActiveLocation: true,
              floorAtZero: offline,
            } as any,
          );
          await manager.query(
            `UPDATE public.sale_item
                SET "stockMode"='location_managed', "stockLocationId"=$2::int,
                    "deductionMovementId"=$3::int, "stockDeductedQuantity"=$4::int
              WHERE id=$1::int`,
            [item.id, stockLocationId, adjustment.movement?.id ?? null,
              adjustment.movement ? Math.abs(Number(adjustment.movement.delta)) : 0],
          );
          if (adjustment.soldOut) depletedProductIds.add(item.productId!);
        } else if (stockConfiguration && stockConfiguration.status !== 'prepared') {
          throw new BadRequestException('This product stock configuration is not active for POS sales.');
        } else if (typeof this.inventory.adjustStockWithMovement === 'function') {
          const adjustment = await this.inventory.adjustStockWithMovement(item.productId!, -item.quantity, reason, {
            referenceType: 'sale',
            referenceId: saved.id,
            userId: cashierId,
            manager,
            floorAtZero: offline,
          });
          await manager.query(
            `UPDATE public.sale_item
                SET "stockMode"='legacy_shared', "stockLocationId"=NULL,
                    "deductionMovementId"=$2::int, "stockDeductedQuantity"=$3::int
              WHERE id=$1::int`,
            [item.id, adjustment.movement?.id ?? null,
              adjustment.movement ? Math.abs(Number(adjustment.movement.delta)) : 0],
          );
          if (adjustment.soldOut) depletedProductIds.add(item.productId!);
        } else {
          await this.inventory.adjustStock(item.productId!, -item.quantity, reason, {
            referenceType: 'sale',
            referenceId: saved.id,
            userId: cashierId,
            manager,
            floorAtZero: offline,
          });
          await manager.query(
            `UPDATE public.sale_item
                SET "stockMode"='legacy_shared', "stockLocationId"=NULL,
                    "deductionMovementId"=NULL, "stockDeductedQuantity"=NULL
              WHERE id=$1::int`,
            [item.id],
          );
        }
      }

      return saved;
    });
    } catch (err: any) {
      // The same offline sale sent twice at once: the second one finds the first.
      if (clientSaleId && err?.code === '23505') {
        const existing = await this.findClientSale(sellerId, clientSaleId, scope);
        if (existing) {
          if (!this.sameClientSalePayload(existing, dto, payments, soldAt, credit)) {
            throw new BadRequestException('Kitambulisho hiki cha mauzo ya POS tayari kimetumika kwa maudhui tofauti.');
          }
          await this.ensureToShipMarked(existing, dto);
          return existing;
        }
      }
      throw err;
    }

    // Stock-depletion notices are sent only after the sale transaction commits.
    for (const productId of depletedProductIds) {
      await this.inventory.notifyStockDepleted(productId);
    }

    // Digital receipt SMS — outside the DB transaction (this is external
    // I/O, not something that should ever roll back a completed sale) and
    // never allowed to fail the request: a seller's manual/local sale is
    // real the moment stock and payment are recorded, regardless of
    // whether the SMS provider is reachable. See CreateSaleDto — a manual
    // sale doesn't require a customer phone at all (in-shop cash sale with
    // no contact info), so this is skipped entirely when none was given.
    // A COD sale gets no receipt SMS: its one text is sent when the shipment is
    // created (goods + boda = total, to pay on delivery; owner 2026-10-22).
    if (saved.customerPhone && !saved.isCod) {
      this.sendReceiptSms(sellerId, saved).catch((e) =>
        console.error('Manual sale receipt SMS failed (non-critical):', e.message),
      );
    }

    // "Itatumwa kwa mteja": apply the one-way mark after the durable sale commit.
    await this.ensureToShipMarked(saved, dto);
    return saved;
  }

  private toShipReady = false;
  private toShipCheckedAt = 0;
  /** sale."toShip" exists once migration 1794500000000 ran. */
  async isToShipReady(): Promise<boolean> {
    if (!this.toShipReady && Date.now() - this.toShipCheckedAt > 60_000) {
      this.toShipCheckedAt = Date.now();
      try {
        const [row] = await this.dataSource.query(`SELECT EXISTS (SELECT 1 FROM information_schema.columns
          WHERE table_schema = 'public' AND table_name = 'sale' AND column_name = 'toShip') AS ok`);
        this.toShipReady = Boolean(row?.ok);
      } catch { this.toShipReady = false; }
    }
    return this.toShipReady;
  }

  /**
   * POS sales waiting to be sent (owner approved 2026-11-02): every pay-on-delivery sale and
   * every sale marked "Itatumwa kwa mteja", not voided, with no shipment yet. Newest first.
   */
  async getSalesToShip(sellerId: number, scope?: SellerScope) {
    const recent = await this.saleRepo.find({
      where: { sellerId, ...this.saleWs(scope), status: SaleStatus.COMPLETED, shipmentTrackingNumber: IsNull() },
      order: { createdAt: 'DESC' },
      take: 100,
    });
    let marked = new Set<number>();
    if (recent.length && (await this.isToShipReady())) {
      const rows: any[] = await this.dataSource.query(
        `SELECT id FROM public.sale WHERE id = ANY($1::int[]) AND "toShip" = true`, [recent.map((x) => x.id)]).catch(() => []);
      marked = new Set(rows.map((r) => Number(r.id)));
    }
    return recent.filter((x) => x.isCod || marked.has(x.id)).slice(0, 50);
  }

  // The customer for a manual/local-POS sale very often did NOT come from
  // Kentexa (a walk-in shopper, a WhatsApp order, a phone call) — this is
  // the one place in the whole app where Kentexa can reach someone who has
  // never heard of it, purely because the SELLER already uses Kentexa to
  // record the sale. See CLAUDE.md-adjacent product spec: "even when the
  // customer did not originate from Kentexa, the seller can use Kentexa to
  // digitize the transaction."
  private async sendReceiptSms(sellerId: number, sale: Sale): Promise<void> {
    const seller = await this.userRepo.findOne({ where: { id: sellerId } });
    const sellerName = (seller as any)?.storeName || seller?.name || 'Muuzaji';
    const owed = Number(sale.balanceDue || 0);
    // A credit sale ("Deni") says what was paid and what is still owed.
    const baseMessage = owed > 0
      ? `${sellerName}: Risiti ${sale.receiptNumber} ya TZS ${Number(sale.total).toLocaleString()}. Umelipa TZS ${Number(sale.amountPaid).toLocaleString()}, deni TZS ${owed.toLocaleString()}.`
      : `KenteXa: Umepokea risiti ${sale.receiptNumber} ya TZS ${Number(sale.total).toLocaleString()} kutoka ${sellerName}.`;
    const message = await this.growthInvite.appendInvite(
      baseMessage,
      sale.customerPhone,
      InviteContext.MANUAL_SALE_CUSTOMER,
    );
    await this.smsService.sendSms(sale.customerPhone!, message);
  }

  // Marks a COD manual sale's remaining balance as collected — the seller
  // (or whoever physically received the cash) confirms it once the
  // customer pays on delivery/pickup. No payment-gateway involvement here,
  // same as the rest of this manual-sale flow: Kentexa records that money
  // changed hands, it never held or moved it electronically.
  async recordCodBalancePayment(sellerId: number, saleId: number, paymentMethod: string, scope?: SellerScope, cashierId?: number): Promise<Sale> {
    if (!PAY_METHODS.includes(paymentMethod)) throw new BadRequestException('Chagua njia sahihi ya kupokea salio.');
    const sale = await this.saleRepo.findOne({ where: { id: saleId, sellerId, ...this.saleWs(scope) } });
    if (!sale) throw new NotFoundException('Sale not found');
    if (!sale.isCod) {
      // A credit sale ("Deni", POS part 1) is collected the same way.
      const [extra] = (await this.isPosReady())
        ? await this.dataSource.query(`SELECT "creditSale" FROM public.sale WHERE id = $1`, [sale.id]) : [];
      if (!extra?.creditSale) throw new BadRequestException('This sale is not a COD sale');
    }
    if (Number(sale.balanceDue) <= 0) {
      throw new BadRequestException('No balance is due on this sale');
    }

    // Lock the sale first, then its linked order/parcel/pickup task. Agent claim uses
    // parcel -> task locking; taking those same locks here makes seller collection
    // serialize with a concurrent Agent claim instead of racing a pre-transaction read.
    let collectedAmount = 0;
    const updated = await this.dataSource.transaction(async (em) => {
      const actorId = Number(cashierId) > 0 ? Number(cashierId) : sellerId;
      await lockPosCashierShift(em, sellerId, actorId);
      const [shiftTable] = await em.query(`SELECT to_regclass('public.pos_shift') IS NOT NULL AS ok`);
      if (shiftTable?.ok) {
        const shiftParams: any[] = [sellerId, actorId];
        let workspaceSql = '';
        if (scope && !scope.delegated && ownershipFlag('SALE_WORKSPACE_ENFORCE')) {
          shiftParams.push(scope.workspaceId ?? null);
          workspaceSql = ` AND sh."workspaceId" IS NOT DISTINCT FROM $3::int`;
        }
        const [latestShift] = await em.query(`SELECT sh.status FROM public.pos_shift sh
          WHERE sh."sellerId" = $1::int AND sh."openedByUserId" = $2::int${workspaceSql}
          ORDER BY sh.id DESC LIMIT 1`, shiftParams);
        if (latestShift?.status === 'closed') {
          throw new BadRequestException('Cashier shift is closed. Open a new shift before collecting this balance.');
        }
      }
      const [current] = await em.query(
        `SELECT status::text AS status, "amountPaid", "balanceDue", payments, "paymentMethod"::text AS "paymentMethod" FROM public.sale
          WHERE id = $1 AND "sellerId" = $2 FOR UPDATE`, [sale.id, sellerId]);
      // A sale can be voided after the pre-transaction read above. The locked
      // row is authoritative: never collect a balance against a voided/refunded
      // sale, even when its legacy balanceDue column is still non-zero.
      if (current?.status !== SaleStatus.COMPLETED) {
        throw new BadRequestException('Only a completed sale can receive a balance payment.');
      }
      const balance = Number(current?.balanceDue ?? 0);
      if (!(Number.isFinite(balance) && balance > 0)) throw new BadRequestException('No balance is due on this sale');
      collectedAmount = balance;

      const linkedRows: any[] = await em.query(
        `SELECT o.id, o."codBalanceCollected", o."paymentMethod"::text AS "paymentMethod",
                (p."superAgentId" IS NOT NULL OR p."destinationSuperAgentId" IS NOT NULL) AS "officeHandles",
                p.id AS "parcelId"
           FROM public.parcel p JOIN public."order" o ON o.id = p."orderId"
          WHERE p."saleId" = $1 AND o.source::text = 'seller_shipment' AND o.status::text <> 'cancelled'
          ORDER BY p.id FOR UPDATE OF o, p`, [sale.id]);
      const linkedOpenRows = linkedRows.filter((row: any) =>
        row.paymentMethod === 'cod' && !row.codBalanceCollected);
      const linkedOpen = linkedOpenRows.length > 0;
      if (linkedOpen) {
        // Lock every parcel/task associated with this sale: legacy data can contain
        // more than one parcel for an order, so checking only the newest could miss
        // an Agent who already claimed an older direct-delivery task.
        const parcelIds = linkedOpenRows.map((row: any) => Number(row.parcelId));
        const tasks: any[] = parcelIds.length
          ? await em.query(
            `SELECT id, status, "servicePath" FROM public.parcel_pickup_task
              WHERE "parcelId" = ANY($1::int[]) AND status IN ('requested','claimed','collected','awaiting_hub')
              ORDER BY "parcelId", id FOR UPDATE`, [parcelIds])
          : [];
        const officeHandles = linkedOpenRows.some((row: any) => !!row.officeHandles);
        const agentHolds = tasks.some((task: any) =>
          task.servicePath === 'direct_delivery' && ['claimed', 'collected'].includes(task.status));
        if (officeHandles || agentHolds) {
          throw new BadRequestException('Mzigo huu unapelekwa na KenteXa: wakala au ofisi atapokea pesa kwa mteja.');
        }
      }

      let history: Array<{ method: string; amount: number; reference: string | null; kind?: string }> = [];
      if (Array.isArray(current?.payments)) {
        history = current.payments.filter((p: any) => p && PAY_METHODS.includes(String(p.method)) && Number.isFinite(Number(p.amount)) && Number(p.amount) > 0);
      } else if (Number(current?.amountPaid) > 0) {
        // Older single-tender sales predate the JSONB breakdown.
        history.push({ method: String(current.paymentMethod || sale.paymentMethod), amount: Number(current.amountPaid), reference: null });
      }
      history.push({ method: paymentMethod, amount: balance, reference: null, kind: 'balance_collection' });
      await em.query(
        `UPDATE public.sale SET "amountPaid" = total, "balanceDue" = 0, payments = $2::jsonb
          WHERE id = $1`, [sale.id, JSON.stringify(history)]);
      const [debtTable] = await em.query(`SELECT to_regclass('public.pos_debt_payment') IS NOT NULL AS ok`);
      if (debtTable?.ok) {
        await em.query(`INSERT INTO public.pos_debt_payment ("sellerId", "workspaceId", kind, "saleId", amount, method, "createdByUserId")
          VALUES ($1::int, $2::int, 'customer', $3::int, $4::numeric, $5::varchar, $6::int)`,
          [sellerId, scope?.workspaceId ?? null, sale.id, balance, paymentMethod, actorId]);
      }
      for (const orderId of new Set(linkedOpenRows.map((row: any) => Number(row.id)))) {
        await recordSellerCodReceived(em, orderId);
      }
      sale.amountPaid = sale.total;
      sale.balanceDue = 0;
      sale.payments = history;
      return sale;
    });

    if (updated.customerPhone) {
      const message = `KenteXa: Asante! Salio la TZS ${collectedAmount.toLocaleString()} kwa risiti ${updated.receiptNumber} limekamilika.`;
      this.smsService
        .sendSms(updated.customerPhone, message)
        .catch((e) => console.error('COD balance-paid SMS failed (non-critical):', e.message));
    }

    return updated;
  }

  async getSales(
    sellerId: number,
    filters: { channel?: string; from?: string; to?: string; limit?: number } = {},
    scope?: SellerScope,
  ) {
    const where: any = { sellerId, ...this.saleWs(scope) };
    if (filters.channel) where.channel = filters.channel;
    if (filters.from && filters.to) {
      where.createdAt = Between(new Date(filters.from), new Date(filters.to));
    }
    return this.saleRepo.find({
      where,
      order: { createdAt: 'DESC' },
      take: filters.limit || 50,
    });
  }

  async getSale(sellerId: number, id: number, scope?: SellerScope) {
    const sale = await this.saleRepo.findOne({ where: { id, sellerId, ...this.saleWs(scope) } });
    if (!sale) throw new NotFoundException('Sale not found');
    return sale;
  }

  // Restores every line item's stock and marks the sale voided. Uses
  // ADJUSTMENT rather than RETURN — voiding is correcting a mistaken sale
  // that never really happened, distinct from a customer physically
  // returning goods after a completed one.
  async voidSale(sellerId: number, id: number, reason: string, actorId: number, scope?: SellerScope) {
    return this.dataSource.transaction(async (manager) => {
      const saleRepo = manager.getRepository(Sale);
      // Serialize concurrent void requests. Without a row lock, two cashiers
      // could both observe COMPLETED and restore the same stock twice.
      const sale = await saleRepo.findOne({
        where: { id, sellerId, ...this.saleWs(scope) },
        lock: { mode: 'pessimistic_write' },
      });
      if (!sale) throw new NotFoundException('Sale not found');
      if (sale.status !== SaleStatus.COMPLETED) {
        throw new BadRequestException('Only a completed sale can be voided');
      }

      // New rows reverse by their immutable per-item movement reference. This
      // preserves duplicate-product line identity and records the exact reversal
      // movement against the originating sale item. Older rows continue through
      // the aggregate compatibility path below.
      for (const item of sale.items) {
        if (!item.productId) continue;
        if (!item.deductionMovementId) {
          // A positive immutable deduction snapshot without its source movement
          // is corrupt allocation history. Do not silently void the sale while
          // leaving stock deducted; zero is the only valid no-movement snapshot.
          if (item.stockDeductedQuantity != null && Number(item.stockDeductedQuantity) > 0) {
            throw new BadRequestException(
              'Cannot void this sale safely: its stock allocation is missing the original deduction movement.',
            );
          }
          continue;
        }
        const [original] = await manager.query(
          `SELECT id, "productId", delta, "stockLocationId"
             FROM public.inventory_movement
            WHERE id=$1::int AND "productId"=$2::int
              AND "referenceType"='sale' AND "referenceId"=$3::int
            FOR UPDATE`,
          [item.deductionMovementId, item.productId, sale.id],
        );
        if (!original || Number(original.delta) > 0 ||
            Number(item.stockDeductedQuantity ?? 0) !== Math.abs(Number(original.delta))) {
          throw new BadRequestException(
            'Cannot void this sale safely: a sale-item stock allocation is missing or inconsistent.',
          );
        }
        const deductedQuantity = Math.abs(Number(original.delta));
        if (deductedQuantity === 0) continue;
        let reversalMovementId: number | null = null;
        if (original.stockLocationId != null) {
          const [configuration] = await manager.query(
            `SELECT status, "workspaceId" AS "workspaceId"
               FROM public.pos_product_stock_configuration
              WHERE "productId"=$1::int FOR UPDATE`,
            [item.productId],
          );
          if (configuration?.status !== 'active' ||
              Number(item.stockLocationId) !== Number(original.stockLocationId) ||
              typeof this.inventory.adjustStockAtLocationWithMovement !== 'function') {
            throw new BadRequestException(
              'Cannot void this location-managed sale safely: its original stock location is unavailable.',
            );
          }
          const reversal = await this.inventory.adjustStockAtLocationWithMovement(
            item.productId,
            deductedQuantity,
            InventoryMovementReason.ADJUSTMENT,
            Number(original.stockLocationId),
            Number(configuration.workspaceId),
            { referenceType: 'sale', referenceId: sale.id, userId: actorId, manager, allowAnyActiveLocation: true },
          );
          reversalMovementId = Number(reversal.movement?.id) || null;
        } else {
          if (typeof this.inventory.adjustStockWithMovement !== 'function') {
            throw new BadRequestException(
              'Cannot void this sale safely: movement-audited stock reversal is unavailable.',
            );
          }
          const reversal = await this.inventory.adjustStockWithMovement(
            item.productId,
            deductedQuantity,
            InventoryMovementReason.ADJUSTMENT,
            { referenceType: 'sale', referenceId: sale.id, userId: actorId, manager },
          );
          reversalMovementId = Number(reversal.movement?.id) || null;
        }
        if (reversalMovementId === null || !Number.isSafeInteger(reversalMovementId) || reversalMovementId <= 0) {
          throw new BadRequestException(
            'Cannot void this sale safely: the reversal movement was not recorded.',
          );
        }
        await manager.query(
          `UPDATE public.sale_item
              SET "reversalMovementId"=$2::int, "stockReversedAt"=now()
            WHERE id=$1::int AND "reversalMovementId" IS NULL`,
          [item.id, reversalMovementId],
        );
      }

      // Aggregate only legacy rows without a per-item deduction reference.
      // A basket may contain duplicate product lines, so keep the historical
      // aggregate reversal for those pre-allocation records.
      const quantitiesByProduct = new Map<number, number>();
      for (const item of sale.items) {
        // A non-null stockDeductedQuantity is the immutable allocation snapshot.
        // Zero means this sale item deducted nothing; do not treat it as a legacy
        // row and restore the full sold quantity. NULL is reserved for older rows
        // (or the pre-movement compatibility path) that need aggregate reversal.
        if (item.deductionMovementId || item.stockDeductedQuantity != null || !item.productId) continue;
        quantitiesByProduct.set(
          item.productId,
          (quantitiesByProduct.get(item.productId) || 0) + Number(item.quantity),
        );
      }

      for (const [productId, totalQuantity] of quantitiesByProduct) {
        // Read the immutable sale movements before consulting current configuration.
        // A product may have been switched back to prepared or its configuration
        // removed since the sale; that must never turn a location-aware reversal
        // into an aggregate stock adjustment.
        const originalMovements = await manager.query(
          `SELECT delta, "stockLocationId"
             FROM public.inventory_movement
            WHERE "productId" = $1::int
              AND "referenceType" = 'sale'
              AND "referenceId" = $2::int
              AND delta < 0
              AND NOT EXISTS (
                SELECT 1
                  FROM public.sale_item AS allocated_item
                 WHERE allocated_item."saleId" = $2::int
                   AND allocated_item."deductionMovementId" = inventory_movement.id
              )
            ORDER BY id ASC
            FOR UPDATE`,
          [productId, sale.id],
        );
        const [configuration] = await manager.query(
          `SELECT status, "workspaceId" AS "workspaceId"
             FROM public.pos_product_stock_configuration
            WHERE "productId" = $1::int
            FOR UPDATE`,
          [productId],
        );
        const hasLocationAwareMovement = originalMovements.some(
          (movement: any) => movement.stockLocationId != null,
        );

        if (configuration?.status === 'active' || hasLocationAwareMovement) {
          const offlineSale = !!(sale.clientSaleId && sale.soldAt);
          const originalLocations = new Set(
            originalMovements.map((movement: any) => Number(movement.stockLocationId)),
          );
          const originalDelta = originalMovements.reduce(
            (sum: number, movement: any) => sum + Number(movement.delta),
            0,
          );
          const originalLocationId = originalMovements[0]?.stockLocationId;
          const validOfflinePartial = offlineSale && originalDelta <= 0 && originalDelta >= -totalQuantity;
          if (configuration?.status !== 'active' ||
              (!originalMovements.length && !offlineSale) ||
              (offlineSale ? !validOfflinePartial : originalDelta !== -totalQuantity) ||
              originalMovements.some((movement: any) =>
                movement.stockLocationId == null ||
                !Number.isSafeInteger(Number(movement.stockLocationId)) ||
                Number(movement.stockLocationId) <= 0) ||
              (originalMovements.length > 0 && originalLocations.size !== 1) ||
              (originalMovements.length > 0 && (!Number.isSafeInteger(Number(originalLocationId)) ||
                Number(originalLocationId) <= 0))) {
            throw new BadRequestException(
              'Cannot void this location-managed sale safely: its active configuration or original stock-location movement is missing or inconsistent.',
            );
          }
          // Offline sales may exceed the location's recorded stock. Restore only
          // the quantity actually deducted; a zero-deduction sale restores none.
          const deductedQuantity = -originalDelta;
          if (deductedQuantity > 0) {
            if (typeof this.inventory.adjustStockAtLocationWithMovement !== 'function') {
              throw new BadRequestException('Location-aware stock reversal is unavailable; sale was not voided.');
            }
            await this.inventory.adjustStockAtLocationWithMovement(
              productId,
              deductedQuantity,
              InventoryMovementReason.ADJUSTMENT,
              Number(originalLocationId),
              Number(configuration.workspaceId),
              {
                referenceType: 'sale',
                referenceId: sale.id,
                userId: actorId,
                manager,
                allowAnyActiveLocation: true,
              },
            );
          }
        } else if (configuration && configuration.status !== 'prepared') {
          throw new BadRequestException(
            'Cannot void this sale while its location-managed stock configuration is suspended.',
          );
        } else {
          // Offline sales are accepted even when recorded stock is lower than the
          // basket quantity. Reverse only what the original inventory ledger
          // actually deducted; restoring the full sold quantity would create stock.
          // A zero-movement offline sale deducted nothing. For pre-ledger legacy
          // sales, retain the historical full-quantity fallback.
          const deductedQuantity = originalMovements.length
            ? -originalMovements.reduce((sum: number, movement: any) => sum + Number(movement.delta), 0)
            : (sale.clientSaleId && sale.soldAt ? 0 : totalQuantity);
          if (!Number.isSafeInteger(deductedQuantity) || deductedQuantity < 0) {
            throw new BadRequestException('Cannot void this sale safely: its original stock deduction is invalid.');
          }
          if (deductedQuantity > 0) {
            await this.inventory.adjustStock(
              productId,
              deductedQuantity,
              InventoryMovementReason.ADJUSTMENT,
              { referenceType: 'sale', referenceId: sale.id, userId: actorId, manager },
            );
          }
        }
      }

      sale.status = SaleStatus.VOIDED;
      sale.voidedReason = reason || null;
      return saleRepo.save(sale);
    });
  }

  // The BIS commerce dashboard — the one place "today's sales by channel,
  // low stock, best sellers, gross profit" (spec §9) actually merges Sale
  // (Local POS + Manual) and Order (Kentexa Online) data, since those are
  // deliberately two different tables (see the approved BIS POS plan for
  // why: Order stays single-product-per-row for online checkout, Sale is
  // the multi-item local/manual transaction). An online order counts as a
  // real sale once payment has gone through — anything still
  // PENDING_PAYMENT or CANCELLED is excluded, same "has the money actually
  // moved" bar Sale.status===COMPLETED uses on the other side.
  async getDashboard(sellerId: number, scope?: SellerScope) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const now = new Date();

    const salesToday = await this.saleRepo.find({
      where: { sellerId, ...this.saleWs(scope), status: SaleStatus.COMPLETED, createdAt: Between(startOfDay, now) },
    });
    const orderPart = workspacePartition(scope, 'o."workspaceId"', ownershipFlag('ORDER_WORKSPACE_ENFORCE'));
    const onlineOrdersToday = await this.orderRepo
      .createQueryBuilder('o')
      .leftJoinAndSelect('o.product', 'product')
      .leftJoin('o.seller', 'seller')
      .where('seller.id = :sellerId', { sellerId })
      .andWhere('o.source = :source', { source: OrderSource.ONLINE })
      // Gross sales and margin include only fully settled orders. COD orders
      // still awaiting collection and upfront-only balances are not revenue.
      .andWhere('o.paymentStatus IN (:...settledPaymentStatuses)', {
        settledPaymentStatuses: [PaymentStatus.PAID, PaymentStatus.RELEASED],
      })
      .andWhere('o.status NOT IN (:...excluded)', {
        excluded: [OrderStatus.PENDING_PAYMENT, OrderStatus.CANCELLED, OrderStatus.DISPUTED],
      })
      .andWhere('o.createdAt >= :start', { start: startOfDay })
      .andWhere(orderPart ? orderPart.clause : '1=1', orderPart?.params ?? {})
      .getMany();

    const byChannel: Record<string, number> = { local_pos: 0, manual: 0, kentexa_online: 0 };
    const byPaymentMethod: Record<string, number> = {};
    let itemsSoldToday = 0;
    let costOfGoodsToday = 0;
    let costOfGoodsComplete = true;

    for (const s of salesToday) {
      byChannel[s.channel] = (byChannel[s.channel] || 0) + Number(s.total);
      const tenderRows = Array.isArray(s.payments) ? s.payments : null;
      if (tenderRows?.length) {
        let cashTender = 0;
        for (const tender of tenderRows) {
          const method = String(tender?.method || '');
          const amount = Number(tender?.amount);
          if (!PAY_METHODS.includes(method) || !Number.isFinite(amount) || amount <= 0) continue;
          if (method === SalePaymentMethod.CASH) cashTender += amount;
          else byPaymentMethod[method] = (byPaymentMethod[method] || 0) + amount;
        }
        // Change is returned to the customer; subtract it once from aggregate cash, not each cash part.
        const netCash = Math.max(0, cashTender - Number(s.changeDue || 0));
        if (netCash > 0) byPaymentMethod[SalePaymentMethod.CASH] = (byPaymentMethod[SalePaymentMethod.CASH] || 0) + netCash;
      } else if (Number(s.amountPaid) > 0) {
        // Legacy sale without split-tender history: report only money actually received.
        const netPaid = Math.max(0, Number(s.amountPaid) - Number(s.changeDue || 0));
        byPaymentMethod[s.paymentMethod] = (byPaymentMethod[s.paymentMethod] || 0) + netPaid;
      }
      for (const item of s.items) {
        itemsSoldToday += item.quantity;
        if (item.costPriceSnapshot == null) {
          costOfGoodsComplete = false;
        } else {
          costOfGoodsToday += Number(item.costPriceSnapshot) * item.quantity;
        }
      }
    }
    for (const o of onlineOrdersToday) {
      byChannel.kentexa_online += Number(o.totalAmount || 0);
      const orderPaymentMethod = String(o.paymentMethod || 'online');
      byPaymentMethod[orderPaymentMethod] = (byPaymentMethod[orderPaymentMethod] || 0) + Number(o.totalAmount || 0);
      itemsSoldToday += o.quantity;
      if (o.costPriceSnapshot == null) {
        costOfGoodsComplete = false;
      } else {
        costOfGoodsToday += Number(o.costPriceSnapshot) * Number(o.quantity || 0);
      }
    }

    const grossSales = byChannel.local_pos + byChannel.manual + byChannel.kentexa_online;
    const reportedCostOfGoods = costOfGoodsComplete ? costOfGoodsToday : null;
    const grossProfit = reportedCostOfGoods == null ? null : grossSales - reportedCostOfGoods;

    // Inventory snapshot — current, not "today".
    const products = await this.productRepo.find({ where: { seller: { id: sellerId } } });
    const totalStockUnits = products.reduce((s, p) => s + Number(p.stock || 0), 0);
    const lowStock = products
      .filter((p) => p.minStockThreshold > 0 && p.stock <= p.minStockThreshold)
      .map((p) => ({ id: p.id, name: p.name, stock: p.stock, minStockThreshold: p.minStockThreshold }));

    // Best sellers — last 30 days, merged across both tables the same way.
    const since30 = new Date();
    since30.setDate(since30.getDate() - 30);
    const salesLast30 = await this.saleRepo.find({
      where: { sellerId, ...this.saleWs(scope), status: SaleStatus.COMPLETED, createdAt: MoreThanOrEqual(since30) },
    });
    const ordersLast30 = await this.orderRepo
      .createQueryBuilder('o')
      .leftJoinAndSelect('o.product', 'product')
      .leftJoin('o.seller', 'seller')
      .where('seller.id = :sellerId', { sellerId })
      .andWhere('o.source = :source', { source: OrderSource.ONLINE })
      // Gross sales and margin include only fully settled orders. COD orders
      // still awaiting collection and upfront-only balances are not revenue.
      .andWhere('o.paymentStatus IN (:...settledPaymentStatuses)', {
        settledPaymentStatuses: [PaymentStatus.PAID, PaymentStatus.RELEASED],
      })
      .andWhere('o.status NOT IN (:...excluded)', {
        excluded: [OrderStatus.PENDING_PAYMENT, OrderStatus.CANCELLED, OrderStatus.DISPUTED],
      })
      .andWhere('o.createdAt >= :start', { start: since30 })
      .andWhere(orderPart ? orderPart.clause : '1=1', orderPart?.params ?? {})
      .getMany();

    const bestSellerMap = new Map<number, { productId: number; name: string; unitsSold: number; revenue: number }>();
    const bump = (productId: number, name: string, qty: number, revenue: number) => {
      const cur = bestSellerMap.get(productId) || { productId, name, unitsSold: 0, revenue: 0 };
      cur.unitsSold += qty;
      cur.revenue += revenue;
      bestSellerMap.set(productId, cur);
    };
    for (const s of salesLast30) {
      for (const item of s.items) {
        if (item.productId) bump(item.productId, item.productName, item.quantity, Number(item.lineTotal));
      }
    }
    for (const o of ordersLast30) {
      if (o.product) bump(o.product.id, o.product.name, o.quantity, Number(o.totalAmount || 0));
    }
    const bestSellers = [...bestSellerMap.values()].sort((a, b) => b.unitsSold - a.unitsSold).slice(0, 10);

    return {
      date: startOfDay.toISOString().slice(0, 10),
      today: {
        byChannel,
        byPaymentMethod,
        total: grossSales,
        salesCount: salesToday.length + onlineOrdersToday.length,
        itemsSold: itemsSoldToday,
      },
      grossSales,
      costOfGoods: reportedCostOfGoods,
      grossProfit,
      inventory: { totalProducts: products.length, totalStockUnits },
      lowStock,
      bestSellers,
    };
  }
}
