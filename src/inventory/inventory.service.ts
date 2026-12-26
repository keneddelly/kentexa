import { Injectable, NotFoundException, BadRequestException, ConflictException, ForbiddenException, Optional } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Product } from '../products/entities/products.entity';
import {
  InventoryMovement,
  InventoryMovementReason,
} from './entities/inventory-movement.entity';
import { InAppNotificationService } from '../notifications/in-app-notification.service';

/**
 * InventoryService — the single place every sales channel touches a
 * Product's stock. Local POS, Kentexa online orders, and manual sales all
 * call adjustStock() so there is exactly one number (Product.stock) and one
 * audit trail (InventoryMovement), never competing per-channel counters.
 */
@Injectable()
export class InventoryService {
  constructor(
    private dataSource: DataSource,
    @Optional() private inAppNotif?: InAppNotificationService,
  ) {}

  /**
   * Applies `delta` to a product's stock and writes one audit row for it,
   * inside a single DB transaction with a row lock so two simultaneous
   * sales can't both consume the same last unit.
   *
   * @param delta   positive to add stock, negative to remove it
   * @param reason  why the stock changed — see InventoryMovementReason
   */
  async adjustStock(
    productId: number,
    delta: number,
    reason: InventoryMovementReason,
    opts: {
      referenceType?: 'order' | 'sale' | 'order_return' | null;
      referenceId?: number | null;
      note?: string | null;
      userId?: number | null;
      // Pass an existing transaction's manager to make this adjustment part
      // of it — used by SalesService so a multi-item sale (several
      // adjustStock calls) commits or rolls back as one atomic unit instead
      // of each line item being its own independent transaction.
      manager?: EntityManager;
      // A sale made offline already happened: stock sold beyond the recorded count goes to
      // zero instead of refusing the sale (the count is corrected at the next stock count).
      floorAtZero?: boolean;
    } = {},
  ): Promise<Product> {
    const result = await this.adjustStockWithMovement(productId, delta, reason, opts);
    return result.product;
  }

  /**
   * Transaction-aware stock mutation that exposes the exact audit movement.
   * Checkout can persist its allocation against this movement in the same
   * transaction. When a caller supplies a manager, notification is deferred
   * to the caller so it cannot escape before the surrounding transaction commits.
   */
  async adjustStockWithMovement(
    productId: number,
    delta: number,
    reason: InventoryMovementReason,
    opts: {
      referenceType?: 'order' | 'sale' | 'order_return' | null;
      referenceId?: number | null;
      note?: string | null;
      userId?: number | null;
      manager?: EntityManager;
      floorAtZero?: boolean;
    } = {},
  ): Promise<{ product: Product; movement: InventoryMovement | null; soldOut: boolean }> {
    if (!delta) {
      const product = await (opts.manager ?? this.dataSource.manager)
        .getRepository(Product).findOneOrFail({ where: { id: productId } });
      return { product, movement: null, soldOut: false };
    }

    let soldOut = false;
    const run = async (manager: EntityManager) => {
      const productRepo = manager.getRepository(Product);
      const product = await productRepo
        .createQueryBuilder('p')
        .setLock('pessimistic_write')
        .where('p.id = :id', { id: productId })
        .getOne();
      if (!product) throw new NotFoundException('Product not found');

      const before = product.stock;
      let newStock = product.stock + delta;
      let note = opts.note ?? null;
      if (newStock < 0 && opts.floorAtZero) {
        note = `${note ? note + ' ' : ''}Imeuzwa bila mtandao: ${-newStock} zaidi ya idadi iliyokuwa imeandikwa.`;
        newStock = 0;
      }
      if (newStock < 0) {
        throw new BadRequestException(
          `Insufficient stock for "${product.name}" — have ${product.stock}, need ${-delta}`,
        );
      }

      soldOut = product.stock > 0 && newStock <= 0;
      product.stock = newStock;
      if (product.stock <= 0) product.isAvailable = false;
      await productRepo.save(product);

      const movement = await manager.getRepository(InventoryMovement).save(
        manager.getRepository(InventoryMovement).create({
          productId,
          delta: newStock - before,
          reason,
          referenceType: opts.referenceType ?? null,
          referenceId: opts.referenceId ?? null,
          balanceAfter: product.stock,
          note,
          createdByUserId: opts.userId ?? null,
        }),
      );

      return { product, movement };
    };

    const result = await (opts.manager ? run(opts.manager) : this.dataSource.transaction(run));
    // An outer transaction owns its post-commit effects. Do not send a notice
    // from inside it: a later rollback would otherwise notify about stock
    // that was never committed.
    if (!opts.manager && soldOut) await this.sendRestockNotice(productId);
    return { ...result, soldOut };
  }

  /**
   * Atomic location-aware stock mutation. Used by marketplace order creation
   * only after a product is explicitly activated and its online fulfilment
   * location has been selected. The caller supplies the order transaction.
   */
  async adjustStockAtLocationWithMovement(
    productId: number,
    delta: number,
    reason: InventoryMovementReason,
    stockLocationId: number,
    workspaceId: number,
    opts: {
      referenceType: 'order' | 'sale';
      referenceId: number;
      note?: string | null;
      userId?: number | null;
      manager: EntityManager;
      allowAnyActiveLocation?: boolean;
      /** An already-completed offline POS sale may exceed the recorded location count. */
      allowOfflineFloorAtZero?: boolean;
    },
  ): Promise<{ product: Product; movement: InventoryMovement; soldOut: boolean }> {
    if (!opts?.manager) throw new BadRequestException('Location stock changes require an active transaction.');
    if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(stockLocationId) ||
      stockLocationId <= 0 || !Number.isSafeInteger(workspaceId) || workspaceId <= 0 ||
      !Number.isSafeInteger(delta) || delta === 0) {
      throw new BadRequestException('Invalid location stock movement.');
    }
    const manager = opts.manager;
    const [product] = await manager.query(`
      SELECT id,name,stock,"sellerId","workspaceId","isAvailable"
        FROM public.product WHERE id=$1::int FOR UPDATE
    `, [productId]).then((r: any[]) => Array.isArray(r?.[0]) ? r[0] : r);
    if (!product) throw new NotFoundException('Product not found.');
    if (Number(product.workspaceId) !== workspaceId) {
      throw new ForbiddenException('Product does not belong to the authenticated workspace.');
    }
    const [location] = await manager.query(`
      SELECT l.id FROM public.pos_stock_location l
      JOIN public.pos_outlet o ON o.id=l."outletId"
      WHERE l.id=$1::int AND l.status='active' AND o.status='active' AND o."workspaceId"=$2::int
      FOR UPDATE OF l,o
    `, [stockLocationId, workspaceId]).then((r: any[]) => Array.isArray(r?.[0]) ? r[0] : r);
    if (!location) throw new ForbiddenException('Online fulfilment location is not active in the authenticated workspace.');
    const [configuration] = await manager.query(`
      SELECT status,"workspaceId","onlineFulfilmentLocationId"
        FROM public.pos_product_stock_configuration
       WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE
    `, [productId, workspaceId]).then((r: any[]) => Array.isArray(r?.[0]) ? r[0] : r);
    if (configuration?.status !== 'active' ||
      (!opts.allowAnyActiveLocation && Number(configuration.onlineFulfilmentLocationId) !== stockLocationId)) {
      throw new ConflictException('Product does not have this active online fulfilment location.');
    }

    const [totals] = await manager.query(`
      SELECT COALESCE(SUM(b.quantity),0)::int AS "locationTotal",
             COUNT(*) FILTER (WHERE l.status <> 'active' OR o.status <> 'active'
               OR o."workspaceId" <> $2::int)::int AS "invalidLocationCount"
        FROM public.pos_stock_balance b
        JOIN public.pos_stock_location l ON l.id=b."stockLocationId"
        JOIN public.pos_outlet o ON o.id=l."outletId"
       WHERE b."productId"=$1::int
    `, [productId, workspaceId]).then((r: any[]) => Array.isArray(r?.[0]) ? r[0] : r);
    const currentStock = Number(product.stock);
    if (Number(totals?.locationTotal ?? 0) !== currentStock || Number(totals?.invalidLocationCount ?? 0) !== 0) {
      throw new ConflictException('Product stock and location balances are not reconciled.');
    }

    const [balance] = await manager.query(`
      SELECT id,quantity FROM public.pos_stock_balance
       WHERE "productId"=$1::int AND "stockLocationId"=$2::int FOR UPDATE
    `, [productId, stockLocationId]).then((r: any[]) => Array.isArray(r?.[0]) ? r[0] : r);
    if (!balance) throw new ConflictException('Online fulfilment location has no product stock balance.');
    const recordedLocationStock = Number(balance.quantity);
    const requestedLocationBalance = recordedLocationStock + delta;
    const offlineLocationShortage = delta < 0 && requestedLocationBalance < 0 && opts.allowOfflineFloorAtZero === true;
    // The offline sale already happened. Clamp the selected location and aggregate
    // product stock independently at zero. If the selected location was short, the
    // location ledger intentionally remains out of balance with Product.stock; the
    // immutable movement note exposes the shortage and subsequent mutations fail
    // the reconciliation check until an operator completes a physical count.
    const appliedDelta = opts.allowOfflineFloorAtZero && delta < 0
      ? Math.max(delta, -currentStock)
      : delta;
    const nextProductStock = currentStock + appliedDelta;
    const nextLocationBalance = offlineLocationShortage ? 0 : requestedLocationBalance;
    const locationShortage = offlineLocationShortage ? -requestedLocationBalance : 0;
    const aggregateShortage = Math.max(0, -(currentStock + delta));
    if (!Number.isSafeInteger(nextProductStock) || nextProductStock < 0 || nextProductStock > 2_147_483_647 ||
      !Number.isSafeInteger(nextLocationBalance) || nextLocationBalance < 0 || nextLocationBalance > 2_147_483_647) {
      const locationLabel = opts.allowAnyActiveLocation ? 'selected POS stock location' : 'online fulfilment location';
      throw new BadRequestException(
        delta < 0 ? `Insufficient stock at the ${locationLabel} — have ${recordedLocationStock}, need ${-delta}`
          : 'Location stock would exceed the supported range.',
      );
    }
    const movementNote = offlineLocationShortage
      ? `Imeuzwa bila mtandao: eneo limekosa ${locationShortage}; upungufu wa jumla ya bidhaa ${aggregateShortage}. Hesabu ya eneo inahitaji uhakiki wa kimwili.`
      : opts.note ?? null;
    await manager.query(`
      UPDATE public.product SET stock=$2::int,
        "isAvailable"=CASE WHEN $2::int <= 0 THEN false ELSE "isAvailable" END,
        "updatedAt"=now()
       WHERE id=$1::int
    `, [productId, nextProductStock]);
    await manager.query(`
      UPDATE public.pos_stock_balance SET quantity=$2::int,"updatedAt"=now() WHERE id=$1::int
    `, [Number(balance.id), nextLocationBalance]);
    const [movement] = await manager.query(`
      INSERT INTO public.inventory_movement
        ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
         "locationBalanceAfter","balanceAfter",note,"createdByUserId")
      VALUES ($1::int,$2::int,$3,$4::varchar,$5::int,$6::int,$7::int,$8::int,$9::varchar,$10::int)
      RETURNING id
    `, [productId, appliedDelta, reason, opts.referenceType, opts.referenceId, stockLocationId,
      nextLocationBalance, nextProductStock, movementNote, opts.userId ?? null]);
    const updatedProduct = {
      ...product,
      stock: nextProductStock,
      isAvailable: nextProductStock <= 0 ? false : product.isAvailable,
    } as Product;
    const savedMovement = {
      id: Number(movement.id), productId, delta: appliedDelta, reason,
      referenceType: opts.referenceType, referenceId: opts.referenceId,
      stockLocationId, locationBalanceAfter: nextLocationBalance,
      balanceAfter: nextProductStock, note: movementNote,
      createdByUserId: opts.userId ?? null,
    } as InventoryMovement;
    const soldOut = currentStock > 0 && nextProductStock <= 0;
    return { product: updatedProduct, movement: savedMovement, soldOut };
  }

  /** Notify only after the transaction that depleted stock has committed. */
  async notifyStockDepleted(productId: number): Promise<void> {
    await this.sendRestockNotice(productId);
  }

  /** One in-app notice to the seller when a product's stock reaches zero. Never throws. */
  private async sendRestockNotice(productId: number): Promise<void> {
    if (!this.inAppNotif) return;
    try {
      const product = await this.dataSource.getRepository(Product).findOne({
        where: { id: productId },
        relations: { seller: true },
      });
      const sellerId = product?.seller?.id;
      if (!sellerId) return;
      await this.inAppNotif.notify({
        userId: sellerId,
        type: 'restock',
        title: 'Bidhaa imeisha',
        body: `"${product.name}" imeisha. Wanunuzi hawaioni tena hadi uongeze idadi.`,
        icon: '📦',
        actionPage: 'SellerProducts',
        actionParam: String(productId),
        sourceType: 'product',
        sourceId: productId,
      });
    } catch (e: any) {
      console.error(`Restock notice failed for product #${productId} (non-critical):`, e?.message);
    }
  }

  async getMovements(productId: number, limit = 50): Promise<InventoryMovement[]> {
    return this.dataSource.getRepository(InventoryMovement).find({
      where: { productId },
      order: { createdAt: 'DESC' },
      take: limit,
    });
  }
}
