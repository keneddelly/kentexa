import { Injectable, NotFoundException, BadRequestException, Optional } from '@nestjs/common';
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
