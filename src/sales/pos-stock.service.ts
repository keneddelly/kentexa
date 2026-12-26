import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { InventoryService } from '../inventory/inventory.service';
import { InventoryMovementReason } from '../inventory/entities/inventory-movement.entity';
import { ownershipFlag } from '../ownership/ownership-feature-flags.service';
import type { SellerScope } from '../business/seller-scope.service';
import { lockPosCashierShift } from './pos-shift-lock';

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

  private async assertCashierShiftNotClosed(manager: any, sellerId: number, userId: number, scope?: SellerScope): Promise<void> {
    const [table] = await manager.query(`SELECT to_regclass('public.pos_shift') IS NOT NULL AS ok`);
    if (!table?.ok) return;
    const params: any[] = [sellerId, userId];
    const workspace = this.ws(scope, 'sh', params);
    const [latest] = await manager.query(`SELECT sh.status FROM public.pos_shift sh
      WHERE sh."sellerId" = $1::int AND sh."openedByUserId" = $2::int${workspace}
      ORDER BY sh.id DESC LIMIT 1`, params);
    if (latest?.status === 'closed') {
      throw new BadRequestException('Cashier shift is closed. Open a new shift before recording another cash transaction.');
    }
  }

  private async assertLocationTablesReady(): Promise<void> {
    const [row] = await this.db.query(`
      SELECT to_regclass('public.pos_product_stock_configuration') IS NOT NULL
        AND to_regclass('public.pos_stock_reconciliation_event') IS NOT NULL AS ok
    `);
    if (!row?.ok) throw new BadRequestException('POS location bootstrap is not installed yet.');
  }

  private async assertLocationCountTransferTablesReady(): Promise<void> {
    await this.assertLocationTablesReady();
    const [row] = await this.db.query(`
      SELECT to_regclass('public.pos_location_stock_count') IS NOT NULL
        AND to_regclass('public.pos_stock_transfer') IS NOT NULL AS ok
    `);
    if (!row?.ok) throw new BadRequestException('POS location counts and transfers are not installed yet.');
  }

  private async assertLocationReceivingTablesReady(): Promise<void> {
    await this.assertLocationTablesReady();
    const [row] = await this.db.query(
      `SELECT to_regclass('public.pos_location_stock_receipt') IS NOT NULL AS ok`,
    );
    if (!row?.ok) throw new BadRequestException('POS location receiving is not installed yet.');
  }

  private async assertLocationStockConsistent(manager: any, productId: number, workspaceId: number, productStock: number): Promise<void> {
    const [totals] = queryRows(await manager.query(`
      SELECT COALESCE(SUM(b.quantity),0)::int AS "locationTotal",
             COUNT(*) FILTER (WHERE l.status <> 'active' OR o.status <> 'active'
               OR o."workspaceId" <> $2::int)::int AS "invalidLocationCount"
        FROM public.pos_stock_balance b
        JOIN public.pos_stock_location l ON l.id=b."stockLocationId"
        JOIN public.pos_outlet o ON o.id=l."outletId"
       WHERE b."productId"=$1::int
    `, [productId, workspaceId]));
    if (Number(totals?.locationTotal ?? 0) !== productStock || Number(totals?.invalidLocationCount ?? 0) !== 0) {
      throw new ConflictException('Product total and active location balances are not reconciled; no location stock operation was applied.');
    }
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
  /** Inventory-manager view of location setup and balances, scoped to the active seller workspace. */
  async locationStockOverview(sellerId: number, scope?: SellerScope) {
    const workspaceId = Number(scope?.workspaceId);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
      return { locations: [], configurations: [] };
    }
    const [schema] = await this.db.query(`
      SELECT to_regclass('public.pos_product_stock_configuration') IS NOT NULL
        AND to_regclass('public.pos_stock_balance') IS NOT NULL
        AND to_regclass('public.pos_stock_location') IS NOT NULL
        AND to_regclass('public.pos_outlet') IS NOT NULL AS ok
    `);
    if (!schema?.ok) return { locations: [], configurations: [] };
    const locations = await this.db.query(`
      SELECT l.id, l.name, l.code, l.type, l.status, l."isDefault",
             o.id AS "outletId", o.name AS "outletName"
        FROM public.pos_stock_location l
        JOIN public.pos_outlet o ON o.id=l."outletId"
       WHERE o."workspaceId"=$1::int
       ORDER BY o.name ASC, l.name ASC, l.id ASC
    `, [workspaceId]);
    const configurations = await this.db.query(`
      SELECT c."productId", c.status, c."onlineFulfilmentLocationId",
             p.name AS "productName", p.stock AS "productStock",
             COALESCE(json_agg(json_build_object(
               'stockLocationId', b."stockLocationId", 'quantity', b.quantity
             ) ORDER BY b."stockLocationId") FILTER (WHERE b.id IS NOT NULL), '[]'::json) AS balances
        FROM public.pos_product_stock_configuration c
        JOIN public.product p ON p.id=c."productId"
        LEFT JOIN public.pos_stock_balance b ON b."productId"=c."productId"
       WHERE c."workspaceId"=$1::int AND p."sellerId"=$2::int AND p."workspaceId"=$1::int
       GROUP BY c."productId", c.status, c."onlineFulfilmentLocationId", p.name, p.stock
       ORDER BY p.name ASC, c."productId" ASC
    `, [workspaceId, sellerId]);
    return {
      locations: locations.map((row: any) => ({
        id: Number(row.id), name: row.name, code: row.code, type: row.type,
        status: row.status, isDefault: Boolean(row.isDefault),
        outletId: Number(row.outletId), outletName: row.outletName,
      })),
      configurations: configurations.map((row: any) => ({
        productId: Number(row.productId), productName: row.productName,
        status: row.status, productStock: Number(row.productStock),
        onlineFulfilmentLocationId: row.onlineFulfilmentLocationId == null ? null : Number(row.onlineFulfilmentLocationId),
        balances: typeof row.balances === 'string' ? JSON.parse(row.balances) : row.balances,
      })),
    };
  }

  /** Read-only POS sale options: active stock locations and products requiring a location selection. */
  async saleLocationOptions(sellerId: number, scope?: SellerScope) {
    const workspaceId = Number(scope?.workspaceId);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
      return { locations: [], managedProductIds: [] as number[] };
    }
    const [schema] = await this.db.query(`
      SELECT to_regclass('public.pos_product_stock_configuration') IS NOT NULL
        AND to_regclass('public.pos_stock_location') IS NOT NULL AS ok
    `);
    if (!schema?.ok) return { locations: [], managedProductIds: [] as number[] };
    const locations = await this.db.query(`
      SELECT l.id
        FROM public.pos_stock_location l
        JOIN public.pos_outlet o ON o.id=l."outletId"
       WHERE l.status='active' AND o.status='active' AND o."workspaceId"=$1::int
       ORDER BY l.id ASC
    `, [workspaceId]);
    const managed = await this.db.query(`
      SELECT c."productId"
        FROM public.pos_product_stock_configuration c
        JOIN public.product p ON p.id=c."productId"
       WHERE c."workspaceId"=$1::int AND c.status='active'
         AND p."sellerId"=$2::int AND p."workspaceId"=$1::int
       ORDER BY c."productId" ASC
    `, [workspaceId, sellerId]);
    return {
      locations: locations.map((row: any) => ({ id: Number(row.id), label: `Mahali #${Number(row.id)}` })),
      managedProductIds: managed.map((row: any) => Number(row.productId)),
    };
  }

  async stock(sellerId: number, scope?: SellerScope) {
    const productParams: any[] = [sellerId];
    const productWorkspace = this.ws(scope, 'p', productParams);
    const salesWorkspace = this.ws(scope, 's', productParams);
    const low: any[] = await this.db.query(`
      SELECT p.id, p.name, p.stock, p."minStockThreshold" AS min,
             COALESCE((SELECT SUM(i.quantity) FROM public.sale_item i JOIN public.sale s ON s.id = i."saleId"
                        WHERE i."productId" = p.id AND s.status = 'completed' AND s."createdAt" > now() - interval '7 days'${salesWorkspace}), 0)::int AS "sold7"
        FROM public.product p
       WHERE p."sellerId" = $1::int AND p."isActive" = true${productWorkspace}
         AND p.stock <= GREATEST(COALESCE(p."minStockThreshold", 0), 3)
       ORDER BY p.stock ASC, p.name ASC LIMIT 50`, productParams);
    const supplierParams: any[] = [sellerId];
    const supplierWorkspace = this.ws(scope, 's', supplierParams);
    const suppliers = (await this.tablesReady())
      ? await this.db.query(`SELECT s.id, s.name, s.phone FROM public.pos_supplier s WHERE s."sellerId" = $1::int${supplierWorkspace} ORDER BY s.name ASC LIMIT 200`, supplierParams)
      : [];
    return {
      ready: await this.tablesReady(),
      low: low.map((r) => ({ id: Number(r.id), name: r.name, stock: Number(r.stock), sold7: Number(r.sold7) })),
      suppliers: suppliers.map((s: any) => ({ id: Number(s.id), name: s.name, phone: s.phone })),
    };
  }

  /** The seller's own products in the authorized workspace among these ids. */
  private async ownProducts(sellerId: number, ids: number[], scope?: SellerScope) {
    const params: any[] = [sellerId, ids];
    const workspace = this.ws(scope, 'p', params);
    const rows: any[] = await this.db.query(
      `SELECT p.id, p.name, p.stock FROM public.product p
        WHERE p."sellerId" = $1::int AND p.id = ANY($2::int[]) ${workspace}`, params);
    const map = new Map(rows.map((r) => [Number(r.id), r]));
    if (ids.some((id) => !map.has(id))) throw new BadRequestException(POS_STOCK_TEXT.badItem);
    return map;
  }

  private async supplierId(sellerId: number, scope: SellerScope | undefined, name: unknown, phone: unknown, manager?: any): Promise<number | null> {
    const n = String(name ?? '').trim().slice(0, 120);
    if (!n) return null;
    const ph = digits(phone).slice(0, 30) || null;
    const workspaceId = scope?.workspaceId ?? null;
    // Legacy null-workspace suppliers retain their own namespace. Workspace
    // suppliers are unique only inside that workspace, never across a seller's
    // separate businesses.
    const conflict = workspaceId == null
      ? `ON CONFLICT ("sellerId", lower(name)) WHERE ("workspaceId" IS NULL)`
      : `ON CONFLICT ("sellerId", "workspaceId", lower(name)) WHERE ("workspaceId" IS NOT NULL)`;
    const [row] = await (manager ?? this.db).query(`
      INSERT INTO public.pos_supplier ("sellerId", "workspaceId", name, phone)
      VALUES ($1::int, $2::int, $3::varchar, $4::varchar)
      ${conflict}
      DO UPDATE SET phone = COALESCE(EXCLUDED.phone, public.pos_supplier.phone)
      RETURNING id`, [sellerId, workspaceId, n, ph]);
    return Number(row.id);
  }

  /**
   * Location-aware receiving is deliberately separate from legacy receive().
   * It only accepts explicitly active product configurations and atomically
   * updates Product.stock, the selected location balance, receipt, item rows,
   * and inventory movements.
   */
  async setOnlineFulfilmentLocation(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    const workspaceId = Number(scope?.workspaceId);
    const productId = Number(body?.productId);
    const stockLocationId = Number(body?.stockLocationId);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0 ||
      !Number.isSafeInteger(productId) || productId <= 0 ||
      !Number.isSafeInteger(stockLocationId) || stockLocationId <= 0) {
      throw new BadRequestException('Choose a valid workspace, product and online fulfilment location.');
    }
    const [schema] = await this.db.query(`
      SELECT EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema='public' AND table_name='pos_product_stock_configuration'
           AND column_name='onlineFulfilmentLocationId'
      ) AS ok
    `);
    if (!schema?.ok) throw new BadRequestException('Online fulfilment location configuration is not installed yet.');

    return this.db.transaction(async (manager) => {
      const [product] = queryRows(await manager.query(`
        SELECT id,stock,"sellerId","workspaceId" FROM public.product WHERE id=$1::int FOR UPDATE
      `, [productId]));
      if (!product) throw new NotFoundException('Product not found.');
      if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
        throw new ForbiddenException('Product does not belong to this seller workspace.');
      }
      const [location] = queryRows(await manager.query(`
        SELECT l.id FROM public.pos_stock_location l
        JOIN public.pos_outlet o ON o.id=l."outletId"
        WHERE l.id=$1::int AND l.status='active' AND o.status='active'
          AND o."workspaceId"=$2::int FOR UPDATE OF l,o
      `, [stockLocationId, workspaceId]));
      if (!location) throw new ForbiddenException('Online fulfilment location is not active in the authenticated workspace.');
      const [configuration] = queryRows(await manager.query(`
        SELECT status,"onlineFulfilmentLocationId" FROM public.pos_product_stock_configuration
         WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE
      `, [productId, workspaceId]));
      if (!configuration) throw new ConflictException('Bootstrap this product before selecting its online fulfilment location.');
      if (configuration.status !== 'prepared') {
        throw new ConflictException('Online fulfilment location can only be changed before product activation.');
      }
      await this.assertLocationStockConsistent(manager, productId, workspaceId, Number(product.stock));
      const [balance] = queryRows(await manager.query(`
        SELECT id FROM public.pos_stock_balance
         WHERE "productId"=$1::int AND "stockLocationId"=$2::int FOR UPDATE
      `, [productId, stockLocationId]));
      if (!balance) throw new ConflictException('The product has no stock balance at the selected fulfilment location.');
      const previousLocationId = configuration.onlineFulfilmentLocationId == null
        ? null : Number(configuration.onlineFulfilmentLocationId);
      if (previousLocationId === stockLocationId) {
        return { productId, onlineFulfilmentLocationId: stockLocationId, activated: false, unchanged: true };
      }
      await manager.query(`
        UPDATE public.pos_product_stock_configuration
           SET "onlineFulfilmentLocationId"=$3::int,"updatedAt"=now()
         WHERE "productId"=$1::int AND "workspaceId"=$2::int AND status='prepared'
      `, [productId, workspaceId, stockLocationId]);
      await manager.query(`
        INSERT INTO public.pos_product_online_fulfilment_event
          ("productId","workspaceId","previousLocationId","newLocationId","actorUserId")
        VALUES ($1::int,$2::int,$3::int,$4::int,$5::int)
      `, [productId, workspaceId, previousLocationId, stockLocationId, userId]);
      return { productId, onlineFulfilmentLocationId: stockLocationId, activated: false, unchanged: false };
    });
  }

  /** Activate location stock only after explicit preparation, fulfilment selection and a locked reconciliation. */
  async activateLocationProduct(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.assertLocationTablesReady();
    const workspaceId = Number(scope?.workspaceId);
    const productId = Number(body?.productId);
    const operationKey = this.locationOperationKey(body?.operationKey);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0 || !Number.isSafeInteger(productId) || productId <= 0) {
      throw new BadRequestException('Choose a valid workspace and product for activation.');
    }
    return this.db.transaction(async (manager) => {
      const [product] = queryRows(await manager.query(`SELECT id,stock,"sellerId","workspaceId", "isActive" FROM public.product WHERE id=$1::int FOR UPDATE`, [productId]));
      if (!product) throw new NotFoundException('Product not found.');
      if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
        throw new ForbiddenException('Product does not belong to this seller workspace.');
      }
      if (product.isActive === false) throw new ConflictException('An inactive product cannot be activated for location stock.');
      const [configuration] = queryRows(await manager.query(`SELECT status,"onlineFulfilmentLocationId" FROM public.pos_product_stock_configuration WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE`, [productId, workspaceId]));
      if (!configuration) throw new ConflictException('Prepare this product for location stock before activation.');
      const [prior] = queryRows(await manager.query(`SELECT id FROM public.pos_product_stock_activation_event WHERE "productId"=$1::int AND "operationKey"=$2::uuid FOR UPDATE`, [productId, operationKey]));
      if (prior && configuration.status === 'active') return { idempotentReplay: true, activated: true, productId, auditEventId: Number(prior.id) };
      if (configuration.status === 'active') throw new ConflictException('Product is already active under location stock authority.');
      if (configuration.status !== 'prepared') throw new ConflictException('Only a prepared product can be activated.');
      const fulfilmentId = Number(configuration.onlineFulfilmentLocationId);
      if (!Number.isSafeInteger(fulfilmentId) || fulfilmentId <= 0) throw new ConflictException('Select an online fulfilment location before activation.');
      const [location] = queryRows(await manager.query(`SELECT l.id FROM public.pos_stock_location l JOIN public.pos_outlet o ON o.id=l."outletId" WHERE l.id=$1::int AND l.status='active' AND o.status='active' AND o."workspaceId"=$2::int FOR UPDATE OF l,o`, [fulfilmentId, workspaceId]));
      if (!location) throw new ConflictException('The configured online fulfilment location is no longer active in this workspace.');
      await this.assertLocationStockConsistent(manager, productId, workspaceId, Number(product.stock));
      // A legacy order can still be cancelled and restore Product.stock through
      // the shared-stock path. A pending legacy return can likewise restock
      // without a location allocation. Neither may cross the activation boundary.
      const [pendingLegacyOrder] = queryRows(await manager.query(`
        SELECT o.id FROM public."order" o
         WHERE o."productId"=$1::int AND o.status NOT IN ('cancelled','completed')
           AND NOT EXISTS (
             SELECT 1 FROM public.pos_stock_allocation a
              WHERE a."orderId"=o.id AND a."productId"=$1::int
                AND a."stockMode"='location_managed' AND a."stockLocationId" IS NOT NULL
           )
         ORDER BY o.id ASC LIMIT 1
      `, [productId]));
      if (pendingLegacyOrder) {
        throw new ConflictException(`Resolve legacy order #${Number(pendingLegacyOrder.id)} before activating location-managed stock.`);
      }
      const [pendingLegacyReturn] = queryRows(await manager.query(`
        SELECT r.id FROM public.order_return r
        JOIN public.order_return_item i ON i."returnId"=r.id
        JOIN public."order" o ON o.id=r."orderId"
        WHERE i."productId"=$1::int AND r.status IN ('requested','approved','in_transit','received')
          AND NOT EXISTS (
            SELECT 1 FROM public.pos_stock_allocation a
             WHERE a."orderId"=o.id AND a."productId"=$1::int
               AND a."stockMode"='location_managed' AND a."stockLocationId" IS NOT NULL
          )
        ORDER BY r.id ASC LIMIT 1
      `, [productId]));
      if (pendingLegacyReturn) {
        throw new ConflictException(`Resolve legacy return #${Number(pendingLegacyReturn.id)} before activating location-managed stock.`);
      }
      const [reconciliation] = queryRows(await manager.query(`
        SELECT "productStock","locationTotal","invalidLocationCount",outcome
          FROM public.pos_stock_reconciliation_event
         WHERE "productId"=$1::int AND "workspaceId"=$2::int AND "eventType"='reconcile'
         ORDER BY "createdAt" DESC,id DESC LIMIT 1 FOR UPDATE
      `, [productId, workspaceId]));
      if (!reconciliation || reconciliation.outcome !== 'balanced' ||
          Number(reconciliation.productStock) !== Number(product.stock) ||
          Number(reconciliation.locationTotal) !== Number(product.stock) ||
          Number(reconciliation.invalidLocationCount) !== 0) {
        throw new ConflictException('Run a successful stock reconciliation after the latest stock changes before activation.');
      }
      const [event] = queryRows(await manager.query(`INSERT INTO public.pos_product_stock_activation_event ("productId","workspaceId","operationKey","stockSnapshot","onlineFulfilmentLocationId","actorUserId") VALUES ($1::int,$2::int,$3::uuid,$4::int,$5::int,$6::int) RETURNING id`, [productId, workspaceId, operationKey, Number(product.stock), fulfilmentId, userId]));
      await manager.query(`UPDATE public.pos_product_stock_configuration SET status='active',"updatedAt"=now() WHERE "productId"=$1::int AND "workspaceId"=$2::int AND status='prepared'`, [productId, workspaceId]);
      return { idempotentReplay: false, activated: true, productId, onlineFulfilmentLocationId: fulfilmentId, quantity: Number(product.stock), auditEventId: Number(event.id) };
    });
  }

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
      unitCost: Number(item?.unitCost ?? 0),
    })).sort((a: any, b: any) => a.productId - b.productId);
    if (items.some((item: any) => !Number.isSafeInteger(item.productId) || item.productId <= 0 ||
      !Number.isSafeInteger(item.quantity) || item.quantity <= 0 || item.quantity > 1_000_000 ||
      !Number.isSafeInteger(item.unitCost) || item.unitCost < 0 || item.unitCost > 99_999_999)) {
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

      const lockedProducts = new Map<number, any>();
      for (const item of items) {
        const [product] = queryRows(await manager.query(`
          SELECT id,name,stock,"sellerId","workspaceId"
            FROM public.product WHERE id=$1::int FOR UPDATE
        `, [item.productId]));
        if (!product) throw new NotFoundException('Product not found.');
        if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
          throw new ForbiddenException('Product does not belong to this seller workspace.');
        }
        lockedProducts.set(item.productId, product);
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
        const product = lockedProducts.get(item.productId);
        const [configuration] = queryRows(await manager.query(`
          SELECT status FROM public.pos_product_stock_configuration
           WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE
        `, [item.productId, workspaceId]));
        if (configuration?.status !== 'active') {
          throw new ConflictException('Location receiving is allowed only for an activated location-managed product.');
        }
        await this.assertLocationStockConsistent(manager, item.productId, workspaceId, Number(product.stock));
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

  async countAtLocation(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.assertLocationCountTransferTablesReady();
    const workspaceId = Number(scope?.workspaceId);
    const stockLocationId = Number(body?.stockLocationId);
    const operationKey = this.locationOperationKey(body?.operationKey);
    const reason = String(body?.reason ?? '').trim().slice(0, 150);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
      throw new ForbiddenException('An active business workspace is required for location stock counts.');
    }
    if (!Number.isSafeInteger(stockLocationId) || stockLocationId <= 0) {
      throw new BadRequestException('Choose a valid stock location.');
    }
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    if (!rawItems.length || rawItems.length > 300) throw new BadRequestException(POS_STOCK_TEXT.noItems);
    if (reason.length < 3) throw new BadRequestException(POS_STOCK_TEXT.reasonShort);
    const items = rawItems.map((item: any) => ({
      productId: Number(item?.productId), countedQuantity: Number(item?.counted),
    })).sort((a: any, b: any) => a.productId - b.productId);
    if (items.some((item: any) => !Number.isSafeInteger(item.productId) || item.productId <= 0 ||
      !Number.isSafeInteger(item.countedQuantity) || item.countedQuantity < 0 || item.countedQuantity > 2_147_483_647) ||
      new Set(items.map((item: any) => item.productId)).size !== items.length) {
      throw new BadRequestException(POS_STOCK_TEXT.badItem);
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({
      sellerId, stockLocationId, reason, items,
    })).digest('hex');

    return this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1::text), hashtext($2::text))', [workspaceId, operationKey]);
      const [replay] = queryRows(await manager.query(`
        SELECT id,"payloadHash" FROM public.pos_location_stock_count
         WHERE "workspaceId"=$1::int AND "operationKey"=$2::uuid FOR UPDATE
      `, [workspaceId, operationKey]));
      if (replay) {
        if (String(replay.payloadHash).trim() !== payloadHash) {
          throw new ConflictException('operationKey was already used with a different stock count payload.');
        }
        const prior = queryRows(await manager.query(`
          SELECT "productId","previousQuantity","countedQuantity",delta,"movementId"
            FROM public.pos_location_stock_count_item WHERE "countId"=$1::int ORDER BY "productId" ASC
        `, [Number(replay.id)]));
        return { id: Number(replay.id), idempotentReplay: true, items: prior.map((row: any) => ({
          productId: Number(row.productId), previous: Number(row.previousQuantity),
          counted: Number(row.countedQuantity), delta: Number(row.delta),
          movementId: row.movementId == null ? null : Number(row.movementId),
        })) };
      }
      const lockedProducts = new Map<number, any>();
      for (const item of items) {
        const [product] = queryRows(await manager.query(`
          SELECT id,name,stock,"sellerId","workspaceId" FROM public.product
           WHERE id=$1::int FOR UPDATE
        `, [item.productId]));
        if (!product) throw new NotFoundException('Product not found.');
        if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
          throw new ForbiddenException('Product does not belong to this seller workspace.');
        }
        lockedProducts.set(item.productId, product);
      }
      const [location] = queryRows(await manager.query(`
        SELECT l.id FROM public.pos_stock_location l
        JOIN public.pos_outlet o ON o.id=l."outletId"
        WHERE l.id=$1::int AND l.status='active' AND o.status='active' AND o."workspaceId"=$2::int
        FOR UPDATE OF l,o
      `, [stockLocationId, workspaceId]));
      if (!location) throw new ForbiddenException('Stock location is not active in the authenticated workspace.');

      const [count] = queryRows(await manager.query(`
        INSERT INTO public.pos_location_stock_count
          ("workspaceId","stockLocationId","operationKey","payloadHash",reason,"createdByUserId")
        VALUES ($1::int,$2::int,$3::uuid,$4::char(64),$5::varchar,$6::int) RETURNING id
      `, [workspaceId, stockLocationId, operationKey, payloadHash, reason, userId]));
      const countId = Number(count.id);
      const results: any[] = [];

      for (const item of items) {
        const product = lockedProducts.get(item.productId);
        const [configuration] = queryRows(await manager.query(`
          SELECT status FROM public.pos_product_stock_configuration
           WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE
        `, [item.productId, workspaceId]));
        if (configuration?.status !== 'active') {
          throw new ConflictException('Location stock counts require an activated location-managed product.');
        }
        const productStock = Number(product.stock);
        await this.assertLocationStockConsistent(manager, item.productId, workspaceId, productStock);
        const [balance] = queryRows(await manager.query(`
          SELECT id,quantity FROM public.pos_stock_balance
           WHERE "productId"=$1::int AND "stockLocationId"=$2::int FOR UPDATE
        `, [item.productId, stockLocationId]));
        if (!balance) throw new ConflictException('Product has no stock balance at the selected location.');
        const previous = Number(balance.quantity);
        const delta = item.countedQuantity - previous;
        const nextProductStock = productStock + delta;
        if (!Number.isSafeInteger(nextProductStock) || nextProductStock < 0 || nextProductStock > 2_147_483_647) {
          throw new ConflictException('Stock count would make the product total invalid.');
        }
        if (delta !== 0) {
          await manager.query('UPDATE public.product SET stock=$2::int,"updatedAt"=now() WHERE id=$1::int', [item.productId, nextProductStock]);
          await manager.query('UPDATE public.pos_stock_balance SET quantity=$2::int,"updatedAt"=now() WHERE id=$1::int', [Number(balance.id), item.countedQuantity]);
        }
        let movementId: number | null = null;
        if (delta !== 0) {
          const [movement] = queryRows(await manager.query(`
            INSERT INTO public.inventory_movement
              ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
               "locationBalanceAfter","balanceAfter",note,"createdByUserId")
            VALUES ($1::int,$2::int,'adjustment','pos_location_count',$3::int,$4::int,
                    $5::int,$6::int,$7::varchar,$8::int) RETURNING id
          `, [item.productId, delta, countId, stockLocationId, item.countedQuantity,
            nextProductStock, `POS stock count: ${reason}`, userId]));
          movementId = Number(movement.id);
        }
        await manager.query(`
          INSERT INTO public.pos_location_stock_count_item
            ("countId","productId","previousQuantity","countedQuantity",delta,"movementId")
          VALUES ($1::int,$2::int,$3::int,$4::int,$5::int,$6::int)
        `, [countId, item.productId, previous, item.countedQuantity, delta, movementId]);
        results.push({ productId: item.productId, previous, counted: item.countedQuantity, delta, movementId });
      }
      return { id: countId, idempotentReplay: false, items: results };
    });
  }

  async transferAtLocation(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.assertLocationCountTransferTablesReady();
    const workspaceId = Number(scope?.workspaceId);
    const productId = Number(body?.productId);
    const sourceLocationId = Number(body?.sourceLocationId);
    const destinationLocationId = Number(body?.destinationLocationId);
    const quantity = Number(body?.quantity);
    const operationKey = this.locationOperationKey(body?.operationKey);
    if (!Number.isSafeInteger(workspaceId) || workspaceId <= 0) {
      throw new ForbiddenException('An active business workspace is required for stock transfers.');
    }
    if (!Number.isSafeInteger(productId) || productId <= 0 || !Number.isSafeInteger(sourceLocationId) ||
      sourceLocationId <= 0 || !Number.isSafeInteger(destinationLocationId) || destinationLocationId <= 0 ||
      sourceLocationId === destinationLocationId || !Number.isSafeInteger(quantity) || quantity <= 0 || quantity > 2_147_483_647) {
      throw new BadRequestException('Choose a product, two different stock locations and a positive quantity.');
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({
      sellerId, productId, sourceLocationId, destinationLocationId, quantity,
    })).digest('hex');

    return this.db.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1::text), hashtext($2::text))', [workspaceId, operationKey]);
      const [replay] = queryRows(await manager.query(`
        SELECT id,"payloadHash","sourceMovementId","destinationMovementId"
          FROM public.pos_stock_transfer
         WHERE "workspaceId"=$1::int AND "operationKey"=$2::uuid FOR UPDATE
      `, [workspaceId, operationKey]));
      if (replay) {
        if (String(replay.payloadHash).trim() !== payloadHash) {
          throw new ConflictException('operationKey was already used with a different stock transfer payload.');
        }
        return {
          id: Number(replay.id), idempotentReplay: true,
          sourceMovementId: replay.sourceMovementId == null ? null : Number(replay.sourceMovementId),
          destinationMovementId: replay.destinationMovementId == null ? null : Number(replay.destinationMovementId),
        };
      }

      const [product] = queryRows(await manager.query(`
        SELECT id,name,stock,"sellerId","workspaceId" FROM public.product WHERE id=$1::int FOR UPDATE
      `, [productId]));
      if (!product) throw new NotFoundException('Product not found.');
      if (Number(product.sellerId) !== sellerId || Number(product.workspaceId) !== workspaceId) {
        throw new ForbiddenException('Product does not belong to this seller workspace.');
      }

      const locationIds = [sourceLocationId, destinationLocationId].sort((a, b) => a - b);
      const locations = queryRows(await manager.query(`
        SELECT l.id FROM public.pos_stock_location l
        JOIN public.pos_outlet o ON o.id=l."outletId"
        WHERE l.id=ANY($1::int[]) AND l.status='active' AND o.status='active'
          AND o."workspaceId"=$2::int
        ORDER BY l.id FOR UPDATE OF l,o
      `, [locationIds, workspaceId]));
      if (locations.length !== 2) throw new ForbiddenException('Both stock locations must be active in the authenticated workspace.');
      const [configuration] = queryRows(await manager.query(`
        SELECT status FROM public.pos_product_stock_configuration
         WHERE "productId"=$1::int AND "workspaceId"=$2::int FOR UPDATE
      `, [productId, workspaceId]));
      if (configuration?.status !== 'active') {
        throw new ConflictException('Stock transfers require an activated location-managed product.');
      }
      const balances = queryRows(await manager.query(`
        SELECT id,"stockLocationId",quantity FROM public.pos_stock_balance
         WHERE "productId"=$1::int AND "stockLocationId"=ANY($2::int[])
         ORDER BY "stockLocationId" FOR UPDATE
      `, [productId, locationIds]));
      if (balances.length !== 2) throw new ConflictException('Both product location balances must exist before transfer.');
      const source = balances.find((row: any) => Number(row.stockLocationId) === sourceLocationId);
      const destination = balances.find((row: any) => Number(row.stockLocationId) === destinationLocationId);
      if (!source || !destination) throw new ConflictException('Both product location balances must exist before transfer.');
      const productStock = Number(product.stock);
      await this.assertLocationStockConsistent(manager, productId, workspaceId, productStock);
      const sourceAfter = Number(source.quantity) - quantity;
      const destinationAfter = Number(destination.quantity) + quantity;
      if (sourceAfter < 0) throw new ConflictException('Insufficient stock at the source location.');
      if (!Number.isSafeInteger(destinationAfter) || destinationAfter > 2_147_483_647) {
        throw new ConflictException('Destination stock would exceed the supported range.');
      }

      const [transfer] = queryRows(await manager.query(`
        INSERT INTO public.pos_stock_transfer
          ("workspaceId","productId","sourceLocationId","destinationLocationId","quantity",
           "operationKey","payloadHash","createdByUserId")
        VALUES ($1::int,$2::int,$3::int,$4::int,$5::int,$6::uuid,$7::char(64),$8::int)
        RETURNING id
      `, [workspaceId, productId, sourceLocationId, destinationLocationId, quantity, operationKey, payloadHash, userId]));
      const transferId = Number(transfer.id);
      await manager.query('UPDATE public.pos_stock_balance SET quantity=$2::int,"updatedAt"=now() WHERE id=$1::int', [Number(source.id), sourceAfter]);
      await manager.query('UPDATE public.pos_stock_balance SET quantity=$2::int,"updatedAt"=now() WHERE id=$1::int', [Number(destination.id), destinationAfter]);
      const [sourceMovement] = queryRows(await manager.query(`
        INSERT INTO public.inventory_movement
          ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
           "locationBalanceAfter","balanceAfter",note,"createdByUserId")
        VALUES ($1::int,$2::int,'adjustment','pos_stock_transfer',$3::int,$4::int,
                $5::int,$6::int,$7::varchar,$8::int) RETURNING id
      `, [productId, -quantity, transferId, sourceLocationId, sourceAfter, productStock,
        'POS stock transfer out', userId]));
      const [destinationMovement] = queryRows(await manager.query(`
        INSERT INTO public.inventory_movement
          ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
           "locationBalanceAfter","balanceAfter",note,"createdByUserId")
        VALUES ($1::int,$2::int,'adjustment','pos_stock_transfer',$3::int,$4::int,
                $5::int,$6::int,$7::varchar,$8::int) RETURNING id
      `, [productId, quantity, transferId, destinationLocationId, destinationAfter, productStock,
        'POS stock transfer in', userId]));
      await manager.query(`
        UPDATE public.pos_stock_transfer SET "sourceMovementId"=$2::int,"destinationMovementId"=$3::int
         WHERE id=$1::int
      `, [transferId, Number(sourceMovement.id), Number(destinationMovement.id)]);
      return {
        id: transferId, idempotentReplay: false,
        sourceMovementId: Number(sourceMovement.id), destinationMovementId: Number(destinationMovement.id),
      };
    });
  }

  async receive(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.need();
    const items = (Array.isArray(body?.items) ? body.items : []).map((i: any) => ({
      productId: Number(i?.productId), qty: Number(i?.qty), unitCost: Number(i?.unitCost ?? 0),
    }));
    if (!items.length) throw new BadRequestException(POS_STOCK_TEXT.noItems);
    if (items.length > 100 || items.some((i: any) =>
      !Number.isSafeInteger(i.productId) || i.productId <= 0 ||
      !Number.isSafeInteger(i.qty) || i.qty <= 0 || i.qty > 1_000_000 ||
      !Number.isSafeInteger(i.unitCost) || i.unitCost < 0 || i.unitCost > 99_999_999)) {
      throw new BadRequestException(POS_STOCK_TEXT.badItem);
    }
    const own = await this.ownProducts(sellerId, [...new Set<number>(items.map((i: any) => i.productId))], scope);
    const unpaidRequested = !!body?.unpaid;
    const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 200) : null;
    const total = items.reduce((s: number, i: any) => s + i.qty * i.unitCost, 0);
    const lines = items.map((i: any) => ({ ...i, name: own.get(i.productId)?.name ?? null }));
    const operationKey = body?.operationKey == null || body.operationKey === ''
      ? null : this.locationOperationKey(body.operationKey);
    const supplierName = String(body?.supplierName ?? '').trim().slice(0, 120) || null;
    const supplierPhone = digits(body?.supplierPhone).slice(0, 30) || null;
    const payloadHash = operationKey ? createHash('sha256').update(JSON.stringify({
      sellerId,
      workspaceId: scope?.workspaceId ?? null,
      items,
      supplierName,
      supplierPhone,
      unpaid: unpaidRequested,
      note,
    })).digest('hex') : null;
    // Receipt, supplier, product costs, stock rows and movement audit must
    // commit together. A failed line must never leave a partial receipt.
    return this.db.transaction(async (manager) => {
      if (operationKey) {
        const workspaceId = scope?.workspaceId ?? null;
        await manager.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [
          `pos-stock-receipt:${sellerId}:${workspaceId ?? 'legacy'}:${operationKey}`,
        ]);
        const prior = queryRows<any>(await manager.query(`
          SELECT id,total,unpaid,items,"payloadHash"
            FROM public.pos_stock_receipt
           WHERE "sellerId"=$1::int AND "workspaceId" IS NOT DISTINCT FROM $2::int
             AND "operationKey"=$3::uuid
           FOR UPDATE
        `, [sellerId, workspaceId, operationKey]));
        if (prior.length) {
          if (String(prior[0].payloadHash ?? '').trim() !== payloadHash) {
            throw new ConflictException('This stock-receipt operation key was already used with a different payload.');
          }
          return {
            id: Number(prior[0].id),
            total: Number(prior[0].total),
            unpaid: Boolean(prior[0].unpaid),
            items: Array.isArray(prior[0].items) ? prior[0].items.length : 0,
            idempotentReplay: true,
          };
        }
      }
      const [locationSchema] = await manager.query(
        `SELECT to_regclass('public.pos_product_stock_configuration') IS NOT NULL AS ok`,
      );
      if (locationSchema?.ok) {
        const configured = queryRows(await manager.query(
          `SELECT "productId" FROM public.pos_product_stock_configuration WHERE "productId"=ANY($1::int[])`,
          [[...new Set<number>(items.map((item: any) => item.productId))]],
        ));
        if (configured.length) {
          throw new ConflictException('Use location-aware receiving for products configured with POS stock locations.');
        }
      }
      const supplierId = await this.supplierId(sellerId, scope, supplierName, supplierPhone, manager);
      const unpaid = unpaidRequested && supplierId != null;
      for (const i of items) {
        await this.inventory.adjustStock(i.productId, i.qty, InventoryMovementReason.PURCHASE, {
          userId, note: note || 'Pokea mzigo (POS)', manager,
        });
        if (i.unitCost > 0) await manager.query(
          `UPDATE public.product SET "costPrice" = $2::numeric WHERE id = $1::int`,
          [i.productId, i.unitCost],
        );
      }
      const [row] = await manager.query(`
        INSERT INTO public.pos_stock_receipt
          ("sellerId", "workspaceId", "supplierId", items, total, unpaid, note, "createdByUserId", "operationKey", "payloadHash")
        VALUES ($1::int, $2::int, $3::int, $4::jsonb, $5::numeric, $6::boolean, $7::varchar, $8::int, $9::uuid, $10::char(64)) RETURNING id`,
        [sellerId, scope?.workspaceId ?? null, supplierId, JSON.stringify(lines), total, unpaid, note, userId, operationKey, payloadHash]);
      return { id: Number(row.id), total, unpaid, items: lines.length, idempotentReplay: false };
    });
  }

  async count(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.need();
    const reason = String(body?.reason ?? '').trim().slice(0, 150);
    const items = (Array.isArray(body?.items) ? body.items : []).map((i: any) => ({ productId: Number(i?.productId), counted: Number(i?.counted) }));
    if (!items.length) throw new BadRequestException(POS_STOCK_TEXT.noItems);
    if (items.length > 300 || items.some((i: any) =>
      !Number.isSafeInteger(i.productId) || i.productId <= 0 ||
      !Number.isSafeInteger(i.counted) || i.counted < 0 || i.counted > 10_000_000) ||
        new Set(items.map((i: any) => i.productId)).size !== items.length) {
      throw new BadRequestException(POS_STOCK_TEXT.badItem);
    }
    const ids = items.map((i: any) => i.productId);
    await this.ownProducts(sellerId, ids, scope);
    // Lock all counted products and calculate deltas from the locked current
    // stock, not a stale pre-transaction read. All count adjustments are atomic.
    return this.db.transaction(async (manager) => {
      const params: any[] = [sellerId, ids];
      const workspace = this.ws(scope, 'p', params);
      const locked = queryRows<any>(await manager.query(
        `SELECT p.id,p.name,p.stock FROM public.product p
          WHERE p."sellerId"=$1::int AND p.id=ANY($2::int[])${workspace}
          ORDER BY p.id FOR UPDATE`,
        params,
      ));
      if (locked.length !== ids.length) throw new BadRequestException(POS_STOCK_TEXT.badItem);
      const [locationSchema] = await manager.query(
        `SELECT to_regclass('public.pos_product_stock_configuration') IS NOT NULL AS ok`,
      );
      if (locationSchema?.ok) {
        const configured = queryRows(await manager.query(
          `SELECT "productId" FROM public.pos_product_stock_configuration WHERE "productId"=ANY($1::int[])`,
          [ids],
        ));
        if (configured.length) {
          throw new ConflictException('Use location-aware stock counts for products configured with POS stock locations.');
        }
      }
      const byId = new Map(items.map((item: any) => [item.productId, item.counted]));
      const changes = locked.map((product: any) => ({
        productId: Number(product.id), name: product.name, before: Number(product.stock),
        after: Number(byId.get(Number(product.id))),
      })).filter((change: any) => change.after !== change.before);
      if (changes.length && reason.length < 3) throw new BadRequestException(POS_STOCK_TEXT.reasonShort);
      for (const change of changes) {
        await this.inventory.adjustStock(change.productId, change.after - change.before,
          InventoryMovementReason.ADJUSTMENT, { userId, note: `Hesabu stoo: ${reason}`, manager });
      }
      return { changed: changes.length, changes };
    });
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
    const supplierParams: any[] = [sellerId];
    const supplierWorkspace = this.ws(scope, 'sp', supplierParams);
    const suppliers: any[] = await this.db.query(`
      SELECT sp.id, sp.name, sp.phone,
             COALESCE((SELECT SUM(total) FROM public.pos_stock_receipt r
                       WHERE r."supplierId" = sp.id AND r."workspaceId" IS NOT DISTINCT FROM sp."workspaceId"
                         AND r.unpaid = true), 0)
           + COALESCE((SELECT SUM(total) FROM public.pos_location_stock_receipt lr
                       WHERE lr."supplierId" = sp.id AND lr."workspaceId" = sp."workspaceId"
                         AND lr.unpaid = true), 0)
           - COALESCE((SELECT SUM(amount) FROM public.pos_debt_payment p
                       WHERE p."supplierId" = sp.id AND p."workspaceId" IS NOT DISTINCT FROM sp."workspaceId"
                         AND p.kind = 'supplier'), 0) AS owed
        FROM public.pos_supplier sp WHERE sp."sellerId" = $1::int${supplierWorkspace}`, supplierParams);
    const owing = suppliers.map((s) => ({ id: Number(s.id), name: s.name, phone: s.phone, owed: Math.max(0, Number(s.owed) || 0) })).filter((s) => s.owed > 0)
      .sort((a, b) => b.owed - a.owed);
    return {
      ready: true,
      customers, customerTotal: customers.reduce((t, c) => t + c.owed, 0),
      suppliers: owing, supplierTotal: owing.reduce((t, s) => t + s.owed, 0),
    };
  }

  private async beginDebtPaymentOperation(em: any, sellerId: number, userId: number, workspaceId: number | null | undefined,
    kind: 'customer' | 'supplier', body: any, target: string | number, amount: number, method: string) {
    const operationKey = body?.operationKey == null || body.operationKey === '' ? null : String(body.operationKey).trim();
    if (!operationKey) return null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationKey)) {
      throw new BadRequestException('Kitambulisho cha muamala si sahihi.');
    }
    const payloadHash = createHash('sha256').update(JSON.stringify({ kind, target, amount, method, workspaceId: workspaceId ?? null })).digest('hex');
    const lockKey = `pos-debt:${sellerId}:${workspaceId ?? 'legacy'}:${kind}:${operationKey}`;
    await em.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [lockKey]);
    const rows = queryRows<any>(await em.query(`SELECT id, "payloadHash", result FROM public.pos_debt_payment_operation
      WHERE "sellerId" = $1::int AND "workspaceId" IS NOT DISTINCT FROM $2::int AND kind = $3::varchar AND "operationKey" = $4::uuid FOR UPDATE`,
      [sellerId, workspaceId ?? null, kind, operationKey]));
    if (rows.length) {
      if (String(rows[0].payloadHash).trim() !== payloadHash) throw new ConflictException('Kitambulisho hiki tayari kimetumika kwa malipo tofauti.');
      if (rows[0].result) return { id: Number(rows[0].id), replay: rows[0].result };
      throw new ConflictException('Malipo haya bado yanachakatwa. Jaribu tena.');
    }
    const inserted = queryRows<any>(await em.query(`INSERT INTO public.pos_debt_payment_operation
      ("sellerId","workspaceId",kind,"operationKey","payloadHash","createdByUserId")
      VALUES ($1::int,$2::int,$3::varchar,$4::uuid,$5::char(64),$6::int) RETURNING id`,
      [sellerId, workspaceId ?? null, kind, operationKey, payloadHash, userId]));
    return { id: Number(inserted[0].id), replay: null };
  }

  private async finishDebtPaymentOperation(em: any, operation: any, result: { paid: number; left: number }) {
    if (operation) await em.query('UPDATE public.pos_debt_payment_operation SET result = $2::jsonb WHERE id = $1::int',
      [operation.id, JSON.stringify(result)]);
    return result;
  }
  /** "Pokea malipo": the customer's payment goes to their oldest unpaid receipts first. */
  async payCustomer(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.need();
    const amount = Number(body?.amount);
    const rawMethod = body?.method == null || body.method === '' ? 'cash' : String(body.method);
    if (!METHODS.includes(rawMethod)) throw new BadRequestException('Chagua njia sahihi ya malipo.');
    const method = rawMethod;
    const customer = String(body?.customerKey ?? '').trim();
    if (!customer || customer === 'n:') {
      throw new BadRequestException('A customer phone number or name is required to identify this debt.');
    }
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException(POS_STOCK_TEXT.badAmount);
    return this.db.transaction(async (em) => {
      const operation = await this.beginDebtPaymentOperation(em, sellerId, userId, scope?.workspaceId, 'customer', body, customer, amount, method);
      if (operation?.replay) return operation.replay;
      // Cash debt collections are part of the drawer snapshot. Serialize them
      // with sale creation and shift closing so no payment falls across close.
      await lockPosCashierShift(em, sellerId, userId);
      // Only cash collections affect a cashier's physical drawer. Electronic
      // collections remain valid after shift close and are still ledgered.
      if (method === 'cash') await this.assertCashierShiftNotClosed(em, sellerId, userId, scope);
      const saleParams: any[] = [sellerId];
      const saleWorkspace = this.ws(scope, 's', saleParams);
      // Lock candidate debts before calculating the balance so two cashiers
      // cannot both accept the same stale customer debt.
      const sales = queryRows<any>(await em.query(`
        SELECT s.id, s."receiptNumber", s."customerName", s."customerPhone", s."balanceDue", s.total,
               s."amountPaid", s."paymentMethod"::text AS "paymentMethod", s.payments,
               COALESCE(s."soldAt", s."createdAt") AS at
          FROM public.sale s
         WHERE s."sellerId" = $1::int AND s.status = 'completed'
           AND s."creditSale" = true AND s."balanceDue" > 0${saleWorkspace}
         ORDER BY COALESCE(s."soldAt", s."createdAt") ASC, s.id ASC
         FOR UPDATE`, saleParams))
        .filter((s) => customerKey(s.customerPhone, s.customerName) === String(body?.customerKey ?? ''));
      if (!sales.length) throw new BadRequestException(POS_STOCK_TEXT.noDebt);
      const owed = sales.reduce((t, s) => t + Number(s.balanceDue || 0), 0);
      if (amount > owed) throw new BadRequestException(POS_STOCK_TEXT.tooMuch);
      let left = amount;
      for (const s of sales) {
        if (left <= 0) break;
        const [cur] = await em.query(`SELECT "balanceDue" FROM public.sale WHERE id = $1::int FOR UPDATE`, [s.id]);
        const due = Number(cur?.balanceDue) || 0;
        const take = Math.min(due, left);
        if (take <= 0) continue;
        // Keep the sale's tender history in sync with the debt ledger so the
        // daily payment-method report includes later collections. Mark these
        // entries explicitly: shift cash is already counted from pos_debt_payment.
        let history: Array<{ method: string; amount: number; reference: string | null; kind?: string }> = [];
        if (Array.isArray(s.payments)) {
          history = s.payments.filter((p: any) => p && METHODS.includes(String(p.method)) &&
            Number.isFinite(Number(p.amount)) && Number(p.amount) > 0);
        } else if (Number(s.amountPaid) > 0) {
          history.push({
            method: METHODS.includes(String(s.paymentMethod)) ? String(s.paymentMethod) : 'cash',
            amount: Number(s.amountPaid),
            reference: null,
          });
        }
        history.push({ method, amount: take, reference: null, kind: 'balance_collection' });
        await em.query(`UPDATE public.sale SET "balanceDue" = "balanceDue" - $2::numeric,
          "amountPaid" = "amountPaid" + $2::numeric, payments = $3::jsonb WHERE id = $1::int`,
          [s.id, take, JSON.stringify(history)]);
        await em.query(`INSERT INTO public.pos_debt_payment ("sellerId", "workspaceId", kind, "saleId", amount, method, "createdByUserId")
          VALUES ($1::int, $2::int, 'customer', $3::int, $4::numeric, $5::varchar, $6::int)`, [sellerId, scope?.workspaceId ?? null, s.id, take, method, userId]);
        left -= take;
      }
      return this.finishDebtPaymentOperation(em, operation, { paid: amount, left: Math.max(0, owed - amount) });
    });
  }

  async paySupplier(sellerId: number, userId: number, body: any, scope?: SellerScope) {
    await this.need();
    const amount = Number(body?.amount);
    const rawMethod = body?.method == null || body.method === '' ? 'cash' : String(body.method);
    if (!METHODS.includes(rawMethod)) throw new BadRequestException('Chagua njia sahihi ya malipo.');
    const method = rawMethod;
    const supplierId = Number(body?.supplierId);
    if (!Number.isSafeInteger(supplierId) || supplierId <= 0) throw new BadRequestException(POS_STOCK_TEXT.noSupplier);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new BadRequestException(POS_STOCK_TEXT.badAmount);
    return this.db.transaction(async (em) => {
      const operation = await this.beginDebtPaymentOperation(em, sellerId, userId, scope?.workspaceId, 'supplier', body, supplierId, amount, method);
      if (operation?.replay) return operation.replay;
      // Supplier cash-outs also affect expected drawer cash and must be ordered
      // before or after shift close as one atomic operation.
      await lockPosCashierShift(em, sellerId, userId);
      // Electronic supplier payments do not move till cash and may be settled
      // independently of the cashier's open/closed shift.
      if (method === 'cash') await this.assertCashierShiftNotClosed(em, sellerId, userId, scope);
      const supplierParams: any[] = [sellerId, supplierId];
      const supplierWorkspace = this.ws(scope, 'sp', supplierParams);
      const [supplierRow] = queryRows<any>(await em.query(`
        SELECT sp.id FROM public.pos_supplier sp
         WHERE sp."sellerId" = $1::int AND sp.id = $2::int${supplierWorkspace}
         FOR UPDATE`, supplierParams));
      if (!supplierRow) throw new BadRequestException(POS_STOCK_TEXT.noSupplier);
      const [balance] = queryRows<any>(await em.query(`
        SELECT
          COALESCE((SELECT SUM(total) FROM public.pos_stock_receipt r
                     WHERE r."supplierId" = sp.id
                       AND r."workspaceId" IS NOT DISTINCT FROM sp."workspaceId" AND r.unpaid = true), 0)
        + COALESCE((SELECT SUM(total) FROM public.pos_location_stock_receipt lr
                     WHERE lr."supplierId" = sp.id
                       AND lr."workspaceId" = sp."workspaceId" AND lr.unpaid = true), 0)
        - COALESCE((SELECT SUM(amount) FROM public.pos_debt_payment p
                     WHERE p."supplierId" = sp.id
                       AND p."workspaceId" IS NOT DISTINCT FROM sp."workspaceId" AND p.kind = 'supplier'), 0) AS owed
          FROM public.pos_supplier sp WHERE sp.id = $1::int`, [supplierId]));
      const owed = Math.max(0, Number(balance?.owed) || 0);
      if (amount > owed) throw new BadRequestException(POS_STOCK_TEXT.tooMuch);
      await em.query(`INSERT INTO public.pos_debt_payment ("sellerId", "workspaceId", kind, "supplierId", amount, method, "createdByUserId")
        VALUES ($1::int, $2::int, 'supplier', $3::int, $4::numeric, $5::varchar, $6::int)`, [sellerId, scope?.workspaceId ?? null, supplierId, amount, method, userId]);
      return this.finishDebtPaymentOperation(em, operation, { paid: amount, left: owed - amount });
    });
  }

  /** For the cashier's drawer: cash taken for customer debts and cash paid to suppliers since the shift opened. */
  async shiftCash(sellerId: number, userId: number, since: Date | string, scope?: SellerScope) {
    if (!(await this.tablesReady())) return { debtIn: 0, supplierOut: 0 };
    const params: any[] = [sellerId, userId, since];
    const workspace = this.ws(scope, 'd', params);
    const [r] = await this.db.query(`
      SELECT COALESCE(SUM(d.amount) FILTER (WHERE d.kind = 'customer'), 0) AS "debtIn",
             COALESCE(SUM(d.amount) FILTER (WHERE d.kind = 'supplier'), 0) AS "supplierOut"
        FROM public.pos_debt_payment d
       WHERE d."sellerId" = $1::int AND d."createdByUserId" = $2::int AND d.method = 'cash' AND d."createdAt" >= $3::timestamptz${workspace}`, params);
    return { debtIn: Number(r?.debtIn) || 0, supplierOut: Number(r?.supplierOut) || 0 };
  }
}
