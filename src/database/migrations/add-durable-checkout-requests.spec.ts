import { AddDurableCheckoutRequests1800004000000 } from './1800004000000-AddDurableCheckoutRequests';
import { AddOrderReturnLifecycle1800005000000 } from './1800005000000-AddOrderReturnLifecycle';
import { AddOrderReturnTransportAssignments1800006000000 } from './1800006000000-AddOrderReturnTransportAssignments';
import { AddPosLocationBootstrap1800006500000 } from './1800006500000-AddPosLocationBootstrap';
import { AddPosLocationReceiving1800007000000 } from './1800007000000-AddPosLocationReceiving';
import { AddPosLocationCountsAndTransfers1800008000000 } from './1800008000000-AddPosLocationCountsAndTransfers';
import { ConfigurePosOnlineFulfilmentLocation1800009000000 } from './1800009000000-ConfigurePosOnlineFulfilmentLocation';
import { ScopePosShiftsByWorkspace1800010000000 } from './1800010000000-ScopePosShiftsByWorkspace';
import { AddSaleItemCostPriceSnapshot1800011000000 } from './1800011000000-AddSaleItemCostPriceSnapshot';
import { AddOrderCostPriceSnapshot1800012000000 } from './1800012000000-AddOrderCostPriceSnapshot';
import { AddPosLocationStockActivation1800013000000 } from './1800013000000-AddPosLocationStockActivation';
import { AddSaleItemStockAllocation1800015000000 } from './1800015000000-AddSaleItemStockAllocation';
import { AddPosDebtPaymentIdempotency1800016000000 } from './1800016000000-AddPosDebtPaymentIdempotency';
import { AddPosStockReceiptIdempotency1800017000000 } from './1800017000000-AddPosStockReceiptIdempotency';
import { AddPosExpenseIdempotency1800018000000 } from './1800018000000-AddPosExpenseIdempotency';
import { AddPosStockAllocations1799270000000 } from './1799270000000-AddPosStockAllocations';
import { migrationTimestamp, selectMigrations } from '../run-migrations-direct';

describe('AddDurableCheckoutRequests1800004000000', () => {
  it('creates buyer-scoped durable identity and per-line outcome constraints', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddDurableCheckoutRequests1800004000000().up(runner);
    const ddl = executed.join('\n');

    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.checkout_request');
    expect(ddl).toContain('FOREIGN KEY ("buyerId") REFERENCES public.user(id) ON DELETE RESTRICT');
    expect(ddl).toContain('UNIQUE INDEX IF NOT EXISTS "UQ_checkout_request_buyer_key"');
    expect(ddl).toContain('CHECK ("payloadHash" ~');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.checkout_request_line');
    expect(ddl).toContain('UNIQUE INDEX IF NOT EXISTS "UQ_checkout_request_line_index"');
    expect(ddl).toContain('FOREIGN KEY ("orderId") REFERENCES public."order"(id) ON DELETE RESTRICT');
    expect(ddl).toContain('"claimToken" varchar(32) NULL');
    expect(ddl).toContain("status = 'processing' AND \"claimToken\" IS NOT NULL");
    expect(ddl).toContain("status = 'created' AND \"claimToken\" IS NULL AND \"orderId\" IS NOT NULL");
    expect(ddl).toContain("status = 'failed' AND \"claimToken\" IS NULL AND \"orderId\" IS NULL AND \"errorCode\" IS NOT NULL");
  });

  it('does not mutate or backfill existing orders', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddDurableCheckoutRequests1800004000000().up(runner);
    expect(executed.some((sql) => /INSERT\s+INTO\s+public\."order"/i.test(sql))).toBe(false);
    expect(executed.some((sql) => /UPDATE\s+public\."order"/i.test(sql))).toBe(false);
  });

  it('production startup bound includes immutable POS sale-item allocations', () => {
    const packageJson = require('../../../package.json');
    const startProd = String(packageJson.scripts['start:prod']);
    const bound = startProd.match(/MIGRATION_RUN_UPTO:-(\d+)/)?.[1];
    expect(bound).toBe('1800018000000');

    const migrations = [
      new AddPosStockAllocations1799270000000(),
      new AddDurableCheckoutRequests1800004000000(),
      new AddOrderReturnLifecycle1800005000000(),
      new AddOrderReturnTransportAssignments1800006000000(),
      new AddPosLocationBootstrap1800006500000(),
      new AddPosLocationReceiving1800007000000(),
      new AddPosLocationCountsAndTransfers1800008000000(),
      new ConfigurePosOnlineFulfilmentLocation1800009000000(),
      new ScopePosShiftsByWorkspace1800010000000(),
      new AddSaleItemCostPriceSnapshot1800011000000(),
      new AddOrderCostPriceSnapshot1800012000000(),
      new AddPosLocationStockActivation1800013000000(),
      new AddSaleItemStockAllocation1800015000000(),
      new AddPosDebtPaymentIdempotency1800016000000(),
      new AddPosStockReceiptIdempotency1800017000000(),
      new AddPosExpenseIdempotency1800018000000(),
    ].map((instance: any) => ({
      instance,
      name: instance.name,
      timestamp: migrationTimestamp(instance),
    }));
    const selection = selectMigrations(migrations, Number(bound));
    expect(selection.selected.map((item) => item.timestamp)).toEqual([1799270000000, 1800004000000, 1800005000000, 1800006000000, 1800006500000, 1800007000000, 1800008000000, 1800009000000, 1800010000000, 1800011000000, 1800012000000, 1800013000000, 1800015000000, 1800016000000, 1800017000000, 1800018000000]);
    expect(selection.excluded).toHaveLength(0);
  });

  it('fails production startup closed when Render keeps a migration bound below the return schema', () => {
    const packageJson = require('../../../package.json');
    const guard = require('../../../scripts/assert-pos-migration-bound.js');
    expect(packageJson.scripts['start:prod']).toContain('scripts/assert-pos-migration-bound.js');
    expect(() => guard.assertMinimumMigrationBound('1800003900000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800004000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800005000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800006000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800006500000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800007000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800008000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800009000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800010000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800011000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800012000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800013000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800015000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800016000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(() => guard.assertMinimumMigrationBound('1800017000000')).toThrow(/requires MIGRATION_RUN_UPTO/);
    expect(guard.assertMinimumMigrationBound('1800018000000')).toBe(1800018000000);
  });

  it('blocks destructive rollback of checkout history', async () => {
    await expect(new AddDurableCheckoutRequests1800004000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});

describe('AddOrderReturnLifecycle1800005000000', () => {
  it('creates return requests, item disposition and immutable custody history', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddOrderReturnLifecycle1800005000000().up(runner);
    const ddl = executed.join('\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.order_return');
    expect(ddl).toContain('REFERENCES public."order"(id) ON DELETE RESTRICT');
    expect(ddl).toContain('"reviewApproved" boolean NOT NULL DEFAULT false');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.order_return_item');
    expect(ddl).toContain("disposition IN ('pending','restock','quarantine','missing')");
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.order_return_custody_event');
    expect(ddl).toContain('UQ_order_return_custody_operation');
    expect(ddl).toContain('UQ_order_return_request_key');
    expect(ddl).toContain('"evidenceRef" varchar(2048) NULL');
    expect(ddl).not.toMatch(/UPDATE\s+public\."order"/i);
  });

  it('does not destructively roll back return and custody history', async () => {
    await expect(new AddOrderReturnLifecycle1800005000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});


describe('AddOrderReturnTransportAssignments1800006000000', () => {
  it('creates dedicated reverse assignments and a single-active-assignment invariant', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddOrderReturnTransportAssignments1800006000000().up(runner);
    const ddl = executed.join('\\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.order_return_transport_assignment');
    expect(ddl).toContain('REFERENCES public.transport_provider(id) ON DELETE RESTRICT');
    expect(ddl).toContain('UQ_order_return_transport_active');
    expect(ddl).toContain('"cancelledByUserId" integer NULL');
    expect(ddl).toContain('"cancelledAt" timestamptz NULL');
    expect(ddl).toContain('"collectionEvidenceRef" varchar(2048) NULL');
    expect(ddl).toContain('"deliveryEvidenceRef" varchar(2048) NULL');
    expect(ddl).toContain('"returnTransportAssignmentId"');
    expect(ddl).not.toContain('ALTER TABLE public.transport_assignment');
  });

  it('does not destructively roll back reverse custody history', async () => {
    await expect(new AddOrderReturnTransportAssignments1800006000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});

describe('AddPosLocationBootstrap1800006500000', () => {
  it('creates a prepared-only configuration and immutable reconciliation audit', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddPosLocationBootstrap1800006500000().up(runner);
    const ddl = executed.join('\\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_product_stock_configuration');
    expect(ddl).toContain(`status varchar(16) NOT NULL DEFAULT 'prepared'`);
    expect(ddl).toContain('REFERENCES public.operational_workspace(id) ON DELETE RESTRICT');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_stock_reconciliation_event');
    expect(ddl).toContain('"invalidLocationCount" integer NOT NULL DEFAULT 0');
    expect(ddl).toContain('UQ_pos_stock_reconciliation_operation');
    expect(ddl).toContain('UQ_pos_stock_reconciliation_single_bootstrap');
    expect(ddl).toContain(`outcome IN ('bootstrapped','balanced','mismatch')`);
  });

  it('preserves bootstrap and reconciliation audit history on rollback', async () => {
    await expect(new AddPosLocationBootstrap1800006500000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});

describe('AddPosLocationReceiving1800007000000', () => {
  it('creates idempotent location receipt and item-to-movement ledger constraints', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddPosLocationReceiving1800007000000().up(runner);
    const ddl = executed.join('\\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_location_stock_receipt');
    expect(ddl).toContain('UNIQUE ("workspaceId","operationKey")');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_location_stock_receipt_item');
    expect(ddl).toContain('UNIQUE ("receiptId","productId")');
    expect(ddl).toContain('REFERENCES public.inventory_movement(id) ON DELETE RESTRICT');
  });

  it('preserves location receiving audit history on rollback', async () => {
    await expect(new AddPosLocationReceiving1800007000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});

describe('AddPosLocationCountsAndTransfers1800008000000', () => {
  it('creates count and paired transfer ledgers with idempotency constraints', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddPosLocationCountsAndTransfers1800008000000().up(runner);
    const ddl = executed.join('\\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_location_stock_count');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_location_stock_count_item');
    expect(ddl).toContain('delta = "countedQuantity" - "previousQuantity"');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_stock_transfer');
    expect(ddl).toContain('UNIQUE ("workspaceId","operationKey")');
    expect(ddl).toContain('CHECK ("sourceLocationId" <> "destinationLocationId")');
  });

  it('preserves count and transfer audit history on rollback', async () => {
    await expect(new AddPosLocationCountsAndTransfers1800008000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});

describe('ConfigurePosOnlineFulfilmentLocation1800009000000', () => {
  it('adds an explicit location foreign key and requires one for active products', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new ConfigurePosOnlineFulfilmentLocation1800009000000().up(runner);
    const ddl = executed.join('\\n');
    expect(ddl).toContain('ADD COLUMN IF NOT EXISTS "onlineFulfilmentLocationId" integer NULL');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_product_online_fulfilment_event');
    expect(ddl).toContain('REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT');
    expect(ddl).toContain("CHECK (status <> 'active' OR \"onlineFulfilmentLocationId\" IS NOT NULL)");
  });

  it('preserves online fulfilment configuration on rollback', async () => {
    await expect(new ConfigurePosOnlineFulfilmentLocation1800009000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});


describe('AddSaleItemStockAllocation1800015000000', () => {
  it('adds immutable sale-item allocation and reversal references', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddSaleItemStockAllocation1800015000000().up(runner);
    const ddl = executed.join('\\n');
    expect(ddl).toContain('ADD COLUMN IF NOT EXISTS "stockMode" varchar(24)');
    expect(ddl).toContain('FOREIGN KEY ("stockLocationId") REFERENCES public.pos_stock_location(id) ON DELETE RESTRICT');
    expect(ddl).toContain('FOREIGN KEY ("deductionMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT');
    expect(ddl).toContain('FOREIGN KEY ("reversalMovementId") REFERENCES public.inventory_movement(id) ON DELETE RESTRICT');
    expect(ddl).toContain('CHECK ("stockDeductedQuantity" IS NULL OR "stockDeductedQuantity" >= 0)');
    expect(ddl).toContain('CHECK (("stockMode"=\'legacy_shared\' AND "stockLocationId" IS NULL) OR ("stockMode"=\'location_managed\' AND "stockLocationId" IS NOT NULL))');
    expect(ddl).toContain('CHECK (("reversalMovementId" IS NULL AND "stockReversedAt" IS NULL) OR ("reversalMovementId" IS NOT NULL AND "stockReversedAt" IS NOT NULL))');
    expect(ddl).toContain('UQ_sale_item_deduction_movement');
    expect(ddl).toContain('UQ_sale_item_reversal_movement');
  });

  it('preserves sale-item allocation history on rollback', async () => {
    await expect(new AddSaleItemStockAllocation1800015000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});
