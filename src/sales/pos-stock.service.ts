import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { InventoryService } from '../inventory/inventory.service';
import { InventoryMovementReason } from '../inventory/entities/inventory-movement.entity';
import { ownershipFlag } from '../ownership/ownership-feature-flags.service';
import type { SellerScope } from '../business/seller-scope.service';

/**
 * POS part 3 (owner approved 2026-11-03, design "KenteXa POS ya kisasa", boards "Stoo" and
 * "Madeni"):
 *   Stoo     Pokea mzigo (goods from a supplier: stock up, cost price kept, "not paid yet" makes
 *            a supplier debt), Hesabu stoo (the real count; the difference is saved with a
 *            reason), Zinakaribia kuisha (running low).
 *   Madeni   customers who owe (POS credit sales with a balance), "Pokea malipo" pays the
 *            oldest first; suppliers the shop owes, "Lipa". Reminders go from the shop's own
 *            WhatsApp/SMS in the browser (owner choice), never KenteXa SMS.
 * Stock changes only through InventoryService (one stock for the till and the online shop).
 * Before migration 1794900000000 everything here is off.
 */
export const POS_STOCK_TEXT = {
  notReady: 'Stoo na madeni bado havijawashwa.',
  noItems: 'Ongeza angalau bidhaa moja.',
  badItem: 'Bidhaa moja si yako au idadi si sahihi.',
  badAmount: 'Andika kiasi sahihi.',
  tooMuch: 'Kiasi kinazidi deni lake.',
  noDebt: 'Mteja huyu hana deni.',
  noSupplier: 'Msambazaji hapatikani.',
  reasonShort: 'Eleza sababu ya tofauti (angalau herufi 3).',
} as const;

function queryRows<T = any>(result: any): T[] {
  return Array.isArray(result?.[0]) ? result[0] : result;
}

const METHODS = ['cash', 'mpesa', 'tigo_pesa', 'airtel_money', 'halopesa', 'bank', 'other'];
const digits = (v: unknown) => String(v ?? '').replace(/[^0-9]/g, '');
/** One customer = same phone (last 9 digits), or the same name when there is no phone. */
export const customerKey = (phone: unknown, name: unknown) => {
  const d = digits(phone).slice(-9);
  return d.length === 9 ? `p:${d}` : `n:${String(name ?? '').trim().toLowerCase()}`;
};

@Injectable()
export class PosStockService {
  private ready = false;
  private checkedAt = 0;

  constructor(private readonly db: DataSource, private readonly inventory: InventoryService) {}

  async tablesReady(): Promise<boolean> {
    if (!this.ready && Date.now() - this.checkedAt > 60_000) {
      this.checkedAt = Date.now();
      try {
        const [r] = await this.db.query(`SELECT to_regclass('public.pos_debt_payment') IS NOT NULL AS ok`);
        this.ready = Boolean(r?.ok);
      } catch { this.ready = false; }
    }
    return this.ready;
  }
  private async need() { if (!(await this.tablesReady())) throw new BadRequestException(POS_STOCK_TEXT.notReady); }

  private async assertLocationTablesReady(): Promise<void> {
    const [row] = await this.db.query(`
      SELECT to_regclass('public.pos_product_stock_configuration') IS NOT NULL
        AND to_regclass('public.pos_stock_reconciliation_event') IS NOT NULL AS ok
    `);
    if (!row?.ok) throw new BadRequestException('POS location bootstrap is not installed yet.');
  }

  private async assertLocationReceivingTablesReady(): Promise<void> {
    await this.assertLocationTablesReady();
    const [row] = await this.db.query(
      `SELECT to_regclass('public.pos_location_stock_receipt') IS NOT NULL AS ok`,
    );
    if (!row?.ok) throw new BadRequestException('POS location receiving is not installed yet.');
  }

  private locationOperationKey(value: unknown): string {
    const key = String(value || '').trim().toLowerCase();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)) {
      throw new BadRequestException('A valid UUID operationKey is required.');
    }
    return key;
  }

  /**
   * Gate B preparation only. The resulting configuration remains 'prepared';
   * no existing sale, online checkout, or stock-adjustment path reads it as
   * active authority until the later transactional location gates are proven.
   */
  async bootstrapLocation(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.assertLocationTablesReady();
    const workspaceId = Number(scope?.workspaceId);
    const productId = Number(body?.productId);
    const stockLocationId = Number(body?.stockLocationId);
    const operationKey = this.locationOperationKey(body?.operationKey);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
      throw new ForbiddenException('An active business workspace is required for location bootstrap.');
    }
    if (!Number.isSafeInteger(productId) || productId <= 0 ||
        !Number.isSafeInteger(stockLocationId) || stockLocationId <= 0) {
      throw new BadRequestException('Choose a valid product and stock location.');
    }

    return this.db.transaction(async (manager) => {
      const [product] = queryRows(await manager.query(`
        SELECT id, "sellerId", "workspaceId", stock
          FROM public.product WHERE id=$1::int FOR UPDATE
      `, [productId]));
      if (!product) throw new NotFoundException('Product not found.');
      if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
        throw new ForbiddenException('Product does not belong to the authenticated seller workspace.');
      }
      const stock = Number(product.stock);
      if (!Number.isSafeInteger(stock) || stock < 0) {
        throw new ConflictException('Product stock is invalid; location bootstrap was not performed.');
      }

      const [location] = queryRows(await manager.query(`
        SELECT l.id
          FROM public.pos_stock_location l
          JOIN public.pos_outlet o ON o.id=l."outletId"
         WHERE l.id=$1::int AND l.status='active' AND o.status='active'
           AND o."workspaceId"=$2::int
         FOR UPDATE OF l,o
      `, [stockLocationId, workspaceId]));
      if (!location) throw new ForbiddenException('Stock location is not active in the authenticated workspace.');

      const [replay] = queryRows(await manager.query(`
        SELECT id, "eventType", "stockLocationId", "productStock"
          FROM public.pos_stock_reconciliation_event
         WHERE "productId"=$1::int AND "operationKey"=$2::uuid
         FOR UPDATE
      `, [productId, operationKey]));
      if (replay) {
        if (replay.eventType !== 'bootstrap' || Number(replay.stockLocationId) !== stockLocationId) {
          throw new ConflictException('operationKey was already used for a different POS stock operation.');
        }
        return {
          idempotentReplay: true, configurationStatus: 'prepared',
          productId, stockLocationId, quantity: Number(replay.productStock), auditEventId: Number(replay.id),
        };
      }

      const [configuration] = queryRows(await manager.query(`
        SELECT "productId" FROM public.pos_product_stock_configuration
         WHERE "productId"=$1::int FOR UPDATE
      `, [productId]));
      if (configuration) throw new ConflictException('Product already has a POS stock-location configuration.');
      const [existingBalance] = queryRows(await manager.query(`
        SELECT id FROM public.pos_stock_balance WHERE "productId"=$1::int LIMIT 1 FOR UPDATE
      `, [productId]));
      if (existingBalance) {
        throw new ConflictException('Unconfigured location balances already exist; reconcile them before bootstrap.');
      }

      await manager.query(`
        INSERT INTO public.pos_product_stock_configuration
          ("productId","workspaceId",status,"sourceStockSnapshot","preparedByUserId")
        VALUES ($1::int,$2::int,'prepared',$3::int,$4::int)
      `, [productId, workspaceId, stock, userId]);
      await manager.query(`
        INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
        VALUES ($1::int,$2::int,$3::int)
      `, [productId, stockLocationId, stock]);
      const [event] = queryRows(await manager.query(`
        INSERT INTO public.pos_stock_reconciliation_event
          ("productId","workspaceId","operationKey","eventType","stockLocationId",
           "productStock","locationTotal","invalidLocationCount",delta,outcome,"actorUserId")
        VALUES ($1::int,$2::int,$3::uuid,'bootstrap',$4::int,$5::int,$5::int,0,0,'bootstrapped',$6::int)
        RETURNING id
      `, [productId, workspaceId, operationKey, stockLocationId, stock, userId]));
      return {
        idempotentReplay: false, configurationStatus: 'prepared',
        productId, stockLocationId, quantity: stock, auditEventId: Number(event.id),
      };
    });
  }

  /** Read-only reconciliation: record the comparison and never repair a mismatch silently. */
  async reconcileLocation(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.assertLocationTablesReady();
    const workspaceId = Number(scope?.workspaceId);
    const productId = Number(body?.productId);
    const operationKey = this.locationOperationKey(body?.operationKey);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
      throw new ForbiddenException('An active business workspace is required for stock reconciliation.');
    }
    if (!Number.isSafeInteger(productId) || productId <= 0) {
      throw new BadRequestException('Choose a valid product.');
    }

    return this.db.transaction(async (manager) => {
      const [product] = queryRows(await manager.query(`
        SELECT id, "sellerId", "workspaceId", stock
          FROM public.product WHERE id=$1::int FOR UPDATE
      `, [productId]));
      if (!product) throw new NotFoundException('Product not found.');
      if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
        throw new ForbiddenException('Product does not belong to the authenticated seller workspace.');
      }
      const [configuration] = queryRows(await manager.query(`
        SELECT status FROM public.pos_product_stock_configuration
         WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE
      `, [productId, workspaceId]));
      if (!configuration) throw new ConflictException('Product has not been prepared for POS location tracking.');

      const [replay] = queryRows(await manager.query(`
        SELECT id,"eventType","productStock","locationTotal","invalidLocationCount",delta,outcome
          FROM public.pos_stock_reconciliation_event
         WHERE "productId"=$1::int AND "operationKey"=$2::uuid
         FOR UPDATE
      `, [productId, operationKey]));
      if (replay) {
        if (replay.eventType !== 'reconcile') {
          throw new ConflictException('operationKey was already used for a different POS stock operation.');
        }
        return {
          idempotentReplay: true, consistent: replay.outcome === 'balanced',
          productStock: Number(replay.productStock), locationTotal: Number(replay.locationTotal),
          invalidLocationCount: Number(replay.invalidLocationCount),
          delta: Number(replay.delta), auditEventId: Number(replay.id),
        };
      }

      const [totals] = queryRows(await manager.query(`
        SELECT COALESCE(SUM(b.quantity),0)::int AS "locationTotal",
               COUNT(*) FILTER (WHERE l.status <> 'active' OR o.status <> 'active'
                 OR o."workspaceId" <> $2::int)::int AS "invalidLocationCount"
          FROM public.pos_stock_balance b
          JOIN public.pos_stock_location l ON l.id=b."stockLocationId"
          JOIN public.pos_outlet o ON o.id=l."outletId"
         WHERE b."productId"=$1::int
      `, [productId, workspaceId]));
      const productStock = Number(product.stock);
      const locationTotal = Number(totals?.locationTotal ?? 0);
      const invalidLocationCount = Number(totals?.invalidLocationCount ?? 0);
      const delta = productStock - locationTotal;
      const outcome = delta === 0 && invalidLocationCount === 0 ? 'balanced' : 'mismatch';
      const [event] = queryRows(await manager.query(`
        INSERT INTO public.pos_stock_reconciliation_event
          ("productId","workspaceId","operationKey","eventType","productStock",
           "locationTotal","invalidLocationCount",delta,outcome,"actorUserId")
        VALUES ($1::int,$2::int,$3::uuid,'reconcile',$4::int,$5::int,$6::int,$7::int,$8::varchar,$9::int)
        RETURNING id
      `, [productId, workspaceId, operationKey, productStock, locationTotal, invalidLocationCount, delta, outcome, userId]));
      return {
        idempotentReplay: false, consistent: outcome === 'balanced',
        productStock, locationTotal, invalidLocationCount, delta, auditEventId: Number(event.id),
      };
    });
  }

  private ws(scope: SellerScope | undefined, alias: string, params: any[]): string {
    if (!scope || (scope as any).delegated || !ownershipFlag('SALE_WORKSPACE_ENFORCE')) return '';
    if (scope.workspaceId == null) return ` AND ${alias}."workspaceId" IS NULL`;
    params.push(scope.workspaceId);
    return ` AND ${alias}."workspaceId" = $${params.length}::int`;
  }

  // ── Stoo ──────────────────────────────────────────────────────────────
  async stock(sellerId: number) {
    const low: any[] = await this.db.query(`
      SELECT p.id, p.name, p.stock, p."minStockThreshold" AS min,
             COALESCE((SELECT SUM(i.quantity) FROM public.sale_item i JOIN public.sale s ON s.id = i."saleId"
                        WHERE i."productId" = p.id AND s.status = 'completed' AND s."createdAt" > now() - interval '7 days'), 0)::int AS "sold7"
        FROM public.product p
       WHERE p."sellerId" = $1::int AND p."isActive" = true
         AND p.stock <= GREATEST(COALESCE(p."minStockThreshold", 0), 3)
       ORDER BY p.stock ASC, p.name ASC LIMIT 50`, [sellerId]);
    const suppliers = (await this.tablesReady())
      ? await this.db.query(`SELECT id, name, phone FROM public.pos_supplier WHERE "sellerId" = $1::int ORDER BY name ASC LIMIT 200`, [sellerId])
      : [];
    return {
      ready: await this.tablesReady(),
      low: low.map((r) => ({ id: Number(r.id), name: r.name, stock: Number(r.stock), sold7: Number(r.sold7) })),
      suppliers: suppliers.map((s: any) => ({ id: Number(s.id), name: s.name, phone: s.phone })),
    };
  }

  /** The seller's own products among these ids (anything else is refused). */
  private async ownProducts(sellerId: number, ids: number[]) {
    const rows: any[] = await this.db.query(`SELECT id, name, stock FROM public.product WHERE "sellerId" = $1::int AND id = ANY($2::int[])`, [sellerId, ids]);
    const map = new Map(rows.map((r) => [Number(r.id), r]));
    if (ids.some((id) => !map.has(id))) throw new BadRequestException(POS_STOCK_TEXT.badItem);
    return map;
  }

  private async supplierId(sellerId: number, scope: SellerScope | undefined, name: unknown, phone: unknown): Promise<number | null> {
    const n = String(name ?? '').trim().slice(0, 120);
    if (!n) return null;
    const ph = digits(phone).slice(0, 30) || null;
    const [row] = await this.db.query(`
      INSERT INTO public.pos_supplier ("sellerId", "workspaceId", name, phone) VALUES ($1::int, $2::int, $3::varchar, $4::varchar)
      ON CONFLICT ("sellerId", lower(name)) DO UPDATE SET phone = COALESCE(EXCLUDED.phone, public.pos_supplier.phone)
      RETURNING id`, [sellerId, scope?.workspaceId ?? null, n, ph]);
    return Number(row.id);
  }

  /**
   * Location-aware receiving is deliberately separate from legacy receive().
   * It only accepts explicitly active product configurations and atomically
   * updates Product.stock, the selected location balance, receipt, item rows,
   * and inventory movements.
   */
  async receiveAtLocation(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.assertLocationReceivingTablesReady();
    const workspaceId = Number(scope?.workspaceId);
    const stockLocationId = Number(body?.stockLocationId);
    const operationKey = this.locationOperationKey(body?.operationKey);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
      throw new ForbiddenException('An active business workspace is required for location receiving.');
    }
    if (!Number.isSafeInteger(stockLocationId) || stockLocationId <= 0) {
      throw new BadRequestException('Choose a valid stock location.');
    }
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (!rawItems.length || rawItems.length > 100) throw new BadRequestException(POS_STOCK_TEXT.noItems);
    const items = rawItems.map((item: any) => ({
      productId: Number(item?.productId),
      quantity: Number(item?.qty),
      unitCost: Math.round(Number(item?.unitCost ?? 0) * 100) / 100,
    })).sort((a: any, b: any) => a.productId - b.productId);
    if (items.some((item: any) => !Number.isSafeInteger(item.productId) || item.productId <= 0 ||
      !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > 1_000_000 ||
      !Number.isFinite(item.unitCost) || item.unitCost < 0 || item.unitCost > 99_999_999.99)) {
      throw new BadRequestException(POS_STOCK_TEXT.badItem);
    }
    if (new Set(items.map((item: any) => item.productId)).size !== items.length) {
      throw new BadRequestException('Each product may appear only once in a location receipt.');
    }
    const supplierId = body?.supplierId == null || body.supplierId === '' ? null : Number(body.supplierId);
    if (supplierId != null && (!Number.isSafeInteger(supplierId) || supplierId <= 0)) {
      throw new BadRequestException('Choose a valid supplier.');
    }
    const unpaid = Boolean(body?.unpaid) && supplierId != null;
    const note = typeof body?.note === 'string' && body.note.trim()
      ? body.note.trim().slice(0, 200) : null;
    const total = items.reduce((sum: number, item: any) => sum + item.quantity * item.unitCost, 0);
    if (!Number.isFinite(total) || total > 999_999_999_999.99) {
      throw new BadRequestException('Receipt total is outside the supported range.');
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({
      sellerId, stockLocationId, supplierId, unpaid, note,
      items: items.map((item: any) => ({
        productId: item.productId, quantity: item.quantity, unitCost: item.unitCost,
      })),
    })).digest('hex');

    return this.db.transaction(async (manager) => {
      await manager.query(
        'SELECT pg_advisory_xact_lock(hashtext($1::text), hashtext($2::text))',
        [workspaceId, operationKey],
      );
      const [replay] = queryRows(await manager.query(`
        SELECT id,"sellerId","payloadHash",total,unpaid
          FROM public.pos_location_stock_receipt
         WHERE "workspaceId"=$1::int AND "operationKey"=$2::uuid
         FOR UPDATE
      `, [workspaceId, operationKey]));
      if (replay) {
        if (Number(replay.sellerId) !== sellerId || String(replay.payloadHash).trim() !== payloadHash) {
          throw new ConflictException('operationKey was already used with a different location receipt payload.');
        }
        const priorItems = queryRows(await manager.query(`
          SELECT "productId",quantity,"unitCost" FROM public.pos_location_stock_receipt_item
           WHERE "receiptId"=$1::int ORDER BY "productId" ASC
        `, [Number(replay.id)]));
        return {
          id: Number(replay.id), idempotentReplay: true, total: Number(replay.total),
          unpaid: Boolean(replay.unpaid), items: priorItems.map((item: any) => ({
            productId: Number(item.productId), qty: Number(item.quantity), unitCost: Number(item.unitCost),
          })),
        };
      }

      const [location] = queryRows(await manager.query(`
        SELECT l.id
          FROM public.pos_stock_location l
          JOIN public.pos_outlet o ON o.id=l."outletId"
         WHERE l.id=$1::int AND l.status='active' AND o.status='active'
           AND o."workspaceId"=$2::int
         FOR UPDATE OF l,o
      `, [stockLocationId, workspaceId]));
      if (!location) throw new ForbiddenException('Stock location is not active in the authenticated workspace.');

      if (supplierId != null) {
        const [supplier] = queryRows(await manager.query(`
          SELECT id FROM public.pos_supplier
           WHERE id=$1::int AND "sellerId"=$2::int AND "workspaceId"=$3::int
           FOR UPDATE
        `, [supplierId, sellerId, workspaceId]));
        if (!supplier) throw new ForbiddenException('Supplier does not belong to this seller workspace.');
      }

      const [receipt] = queryRows(await manager.query(`
        INSERT INTO public.pos_location_stock_receipt
          ("sellerId","workspaceId","supplierId","stockLocationId","operationKey","payloadHash",
           total,unpaid,note,"createdByUserId")
        VALUES ($1::int,$2::int,$3::int,$4::int,$5::uuid,$6::char(64),
                $7::numeric,$8::boolean,$9::varchar,$10::int)
        RETURNING id
      `, [sellerId, workspaceId, supplierId, stockLocationId, operationKey,
        payloadHash, total, unpaid, note, userId]));
      const receiptId = Number(receipt.id);
      const savedItems: any[] = [];

      for (const item of items) {
        const [product] = queryRows(await manager.query(`
          SELECT id,name,stock,"sellerId","workspaceId"
            FROM public.product WHERE id=$1::int FOR UPDATE
        `, [item.productId]));
        if (!product) throw new NotFoundException('Product not found.');
        if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
          throw new ForbiddenException('Product does not belong to this seller workspace.');
        }
        const [configuration] = queryRows(await manager.query(`
          SELECT status FROM public.pos_product_stock_configuration
           WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE
        `, [item.productId, workspaceId]));
        if (configuration?.status !== 'active') {
          throw new ConflictException('Location receiving is allowed only for an activated location-managed product.');
        }
        const [balance] = queryRows(await manager.query(`
          SELECT id,quantity FROM public.pos_stock_balance
           WHERE "productId"=$1::int AND "stockLocationId"=$2::int FOR UPDATE
        `, [item.productId, stockLocationId]));
        if (!balance) throw new ConflictException('Product has no stock balance at the selected location.');
        const nextProductStock = Number(product.stock) + item.quantity;
        const nextLocationBalance = Number(balance.quantity) + item.quantity;
        if (!Number.isSafeInteger(nextProductStock) || nextProductStock > 2_147_483_647 ||
            !Number.isSafeInteger(nextLocationBalance) || nextLocationBalance > 2_147_483_647) {
          throw new ConflictException('Stock quantity would exceed the supported range.');
        }
        await manager.query(`
          UPDATE public.product SET stock=$2::int,
            "costPrice"=CASE WHEN $3::numeric > 0 THEN $3::numeric ELSE "costPrice" END,
            "updatedAt"=now()
           WHERE id=$1::int
        `, [item.productId, nextProductStock, item.unitCost]);
        await manager.query(`
          UPDATE public.pos_stock_balance SET quantity=$3::int,"updatedAt"=now()
           WHERE id=$1::int AND "productId"=$2::int
        `, [Number(balance.id), item.productId, nextLocationBalance]);
        const [movement] = queryRows(await manager.query(`
          INSERT INTO public.inventory_movement
            ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
             "locationBalanceAfter","balanceAfter",note,"createdByUserId")
          VALUES ($1::int,$2::int,'purchase','pos_location_receipt',$3::int,$4::int,
                  $5::int,$6::int,$7::varchar,$8::int)
          RETURNING id
        `, [item.productId, item.quantity, receiptId, stockLocationId,
          nextLocationBalance, nextProductStock, note || 'POS location stock receipt', userId]));
        await manager.query(`
          INSERT INTO public.pos_location_stock_receipt_item
            ("receiptId","productId",quantity,"unitCost","movementId")
          VALUES ($1::int,$2::int,$3::int,$4::numeric,$5::int)
        `, [receiptId, item.productId, item.quantity, item.unitCost, Number(movement.id)]);
        savedItems.push({ productId: item.productId, name: product.name, qty: item.quantity, unitCost: item.unitCost });
      }
      return { id: receiptId, idempotentReplay: false, total, unpaid, items: savedItems };
    });
  }

  async receive(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.need();
    const items = (Array.isArray(body?.items) ? body.items : []).map((i: any) => ({
      productId: Number(i?.productId), qty: Math.round(Number(i?.qty)), unitCost: Math.round(Number(i?.unitCost) || 0),
    }));
    if (!items.length) throw new BadRequestException(POS_STOCK_TEXT.noItems);
    if (items.length > 100 || items.some((i: any) => !Number.isInteger(i.productId) || i.productId <= 0 || !(i.qty > 0) || i.qty > 1_000_000 || i.unitCost < 0)) {
      throw new BadRequestException(POS_STOCK_TEXT.badItem);
    }
    const own = await this.ownProducts(sellerId, [...new Set<number>(items.map((i: any) => i.productId))]);
    const supplierId = await this.supplierId(sellerId, scope, body?.supplierName, body?.supplierPhone);
    const unpaid = !!body?.unpaid && supplierId != null;
    const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : null;
    for (const i of items) {
      await this.inventory.adjustStock(i.productId, i.qty, InventoryMovementReason.PURCHASE, { userId, note: note || 'Pokea mzigo (POS)' });
      if (i.unitCost > 0) await this.db.query(`UPDATE public.product SET "costPrice" = $2::numeric WHERE id = $1::int`, [i.productId, i.unitCost]);
    }
    const total = items.reduce((s: number, i: any) => s + i.qty * i.unitCost, 0);
    const lines = items.map((i: any) => ({ ...i, name: own.get(i.productId)?.name ?? null }));
    const [row] = await this.db.query(`
      INSERT INTO public.pos_stock_receipt ("sellerId", "workspaceId", "supplierId", items, total, unpaid, note, "createdByUserId")
      VALUES ($1::int, $2::int, $3::int, $4::jsonb, $5::numeric, $6::boolean, $7::varchar, $8::int) RETURNING id`,
      [sellerId, scope?.workspaceId ?? null, supplierId, JSON.stringify(lines), total, unpaid, note, userId]);
    return { id: Number(row.id), total, unpaid, items: lines.length };
  }

  async count(sellerId: number, userId: number, body: any) {
    await this.need();
    const reason = String(body?.reason ?? '').trim().slice(0, 150);
    const items = (Array.isArray(body?.items) ? body.items : []).map((i: any) => ({ productId: Number(i?.productId), counted: Math.round(Number(i?.counted)) }));
    if (!items.length) throw new BadRequestException(POS_STOCK_TEXT.noItems);
    if (items.length > 300 || items.some((i: any) => !Number.isInteger(i.productId) || !(i.counted >= 0) || i.counted > 10_000_000)) throw new BadRequestException(POS_STOCK_TEXT.badItem);
    const own = await this.ownProducts(sellerId, [...new Set<number>(items.map((i: any) => i.productId))]);
    const changes = items.map((i: any) => ({ productId: i.productId, name: own.get(i.productId).name, before: Number(own.get(i.productId).stock), after: i.counted }))
      .filter((c: any) => c.after !== c.before);
    if (changes.length && reason.length < 3) throw new BadRequestException(POS_STOCK_TEXT.reasonShort);
    for (const c of changes) {
      await this.inventory.adjustStock(c.productId, c.after - c.before, InventoryMovementReason.ADJUSTMENT, { userId, note: `Hesabu stoo: ${reason}` });
    }
    return { changed: changes.length, changes };
  }

  // ── Madeni ────────────────────────────────────────────────────────────
  private async creditSales(sellerId: number, scope?: SellerScope) {
    const params: any[] = [sellerId];
    const w = this.ws(scope, 's', params);
    const rows: any[] = await this.db.query(`
      SELECT s.id, s."receiptNumber", s."customerName", s."customerPhone", s."balanceDue", s.total, COALESCE(s."soldAt", s."createdAt") AS at
        FROM public.sale s
       WHERE s."sellerId" = $1::int AND s.status = 'completed' AND s."creditSale" = true AND s."balanceDue" > 0${w}
       ORDER BY COALESCE(s."soldAt", s."createdAt") ASC, s.id ASC`, params);
    return rows.map((r) => ({ ...r, id: Number(r.id), balanceDue: Number(r.balanceDue), total: Number(r.total) }));
  }

  async debts(sellerId: number, scope?: SellerScope) {
    if (!(await this.tablesReady())) return { ready: false, customers: [], suppliers: [], customerTotal: 0, supplierTotal: 0 };
    const sales = await this.creditSales(sellerId, scope);
    const groups = new Map<string, any>();
    for (const s of sales) {
      const key = customerKey(s.customerPhone, s.customerName);
      const g = groups.get(key) || { key, name: s.customerName || 'Mteja', phone: s.customerPhone || null, owed: 0, sales: [] as any[], since: s.at };
      g.owed += s.balanceDue;
      g.sales.push({ id: s.id, receiptNumber: s.receiptNumber, at: s.at, balanceDue: s.balanceDue, total: s.total });
      groups.set(key, g);
    }
    const customers = [...groups.values()].sort((a, b) => b.owed - a.owed);
    const suppliers: any[] = await this.db.query(`
      SELECT sp.id, sp.name, sp.phone,
             COALESCE((SELECT SUM(total) FROM public.pos_stock_receipt r WHERE r."supplierId" = sp.id AND r.unpaid = true), 0)
           + COALESCE((SELECT SUM(total) FROM public.pos_location_stock_receipt lr WHERE lr."supplierId" = sp.id AND lr.unpaid = true), 0)
           - COALESCE((SELECT SUM(amount) FROM public.pos_debt_payment p WHERE p."supplierId" = sp.id AND p.kind = 'supplier'), 0) AS owed
        FROM public.pos_supplier sp WHERE sp."sellerId" = $1::int`, [sellerId]);
    const owing = suppliers.map((s) => ({ id: Number(s.id), name: s.name, phone: s.phone, owed: Math.max(0, Math.round(Number(s.owed))) })).filter((s) => s.owed > 0)
      .sort((a, b) => b.owed - a.owed);
    return {
      ready: true,
      customers, customerTotal: customers.reduce((t, c) => t + c.owed, 0),
      suppliers: owing, supplierTotal: owing.reduce((t, s) => t + s.owed, 0),
    };
  }

  /** "Pokea malipo": the customer's payment goes to their oldest unpaid receipts first. */
  async payCustomer(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.need();
    const amount = Math.round(Number(body?.amount));
    const method = METHODS.includes(String(body?.method)) ? String(body.method) : 'cash';
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException(POS_STOCK_TEXT.badAmount);
    const sales = (await this.creditSales(sellerId, scope)).filter((s) => customerKey(s.customerPhone, s.customerName) === String(body?.customerKey ?? ''));
    if (!sales.length) throw new BadRequestException(POS_STOCK_TEXT.noDebt);
    const owed = sales.reduce((t, s) => t + s.balanceDue, 0);
    if (amount > Math.round(owed)) throw new BadRequestException(POS_STOCK_TEXT.tooMuch);
    let left = amount;
    await this.db.transaction(async (em) => {
      for (const s of sales) {
        if (left <= 0) break;
        const [cur] = await em.query(`SELECT "balanceDue" FROM public.sale WHERE id = $1::int FOR UPDATE`, [s.id]);
        const due = Number(cur?.balanceDue) || 0;
        const take = Math.min(due, left);
        if (take <= 0) continue;
        await em.query(`UPDATE public.sale SET "balanceDue" = "balanceDue" - $2::numeric, "amountPaid" = "amountPaid" + $2::numeric WHERE id = $1::int`, [s.id, take]);
        await em.query(`INSERT INTO public.pos_debt_payment ("sellerId", "workspaceId", kind, "saleId", amount, method, "createdByUserId")
          VALUES ($1::int, $2::int, 'customer', $3::int, $4::numeric, $5::varchar, $6::int)`, [sellerId, scope?.workspaceId ?? null, s.id, take, method, userId]);
        left -= take;
      }
    });
    return { paid: amount, left: Math.max(0, Math.round(owed - amount)) };
  }

  async paySupplier(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.need();
    const amount = Math.round(Number(body?.amount));
    const method = METHODS.includes(String(body?.method)) ? String(body.method) : 'cash';
    if (!Number.isFinite(amount) || amount <= 0) throw new BadRequestException(POS_STOCK_TEXT.badAmount);
    const supplier = (await this.debts(sellerId, scope)).suppliers.find((s: any) => s.id === Number(body?.supplierId));
    if (!supplier) throw new BadRequestException(POS_STOCK_TEXT.noSupplier);
    if (amount > supplier.owed) throw new BadRequestException(POS_STOCK_TEXT.tooMuch);
    await this.db.query(`INSERT INTO public.pos_debt_payment ("sellerId", "workspaceId", kind, "supplierId", amount, method, "createdByUserId")
      VALUES ($1::int, $2::int, 'supplier', $3::int, $4::numeric, $5::varchar, $6::int)`, [sellerId, scope?.workspaceId ?? null, supplier.id, amount, method, userId]);
    return { paid: amount, left: supplier.owed - amount };
  }

  /** For the cashier's drawer: cash taken for customer debts and cash paid to suppliers since the shift opened. */
  async shiftCash(sellerId: number, userId: number, since: Date | string) {
    if (!(await this.tablesReady())) return { debtIn: 0, supplierOut: 0 };
    const [r] = await this.db.query(`
      SELECT COALESCE(SUM(amount) FILTER (WHERE kind = 'customer'), 0) AS "debtIn",
             COALESCE(SUM(amount) FILTER (WHERE kind = 'supplier'), 0) AS "supplierOut"
        FROM public.pos_debt_payment
       WHERE "sellerId" = $1::int AND "createdByUserId" = $2::int AND method = 'cash' AND "createdAt" >= $3::timestamptz`, [sellerId, userId, since]);
    return { debtIn: Number(r?.debtIn) || 0, supplierOut: Number(r?.supplierOut) || 0 };
  }
}
