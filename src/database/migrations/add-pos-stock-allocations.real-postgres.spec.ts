import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../../business/b5b-closure-test-db';
import { AddPosStockAllocations1799270000000 } from './1799270000000-AddPosStockAllocations';

// Dedicated allow-listed local PostgreSQL test database only. Never points at Render.
const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS stock allocation migration: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  const migration = new AddPosStockAllocations1799270000000();
  const rowsOf = (result: any) => Array.isArray(result?.[0]) ? result[0] : result;

  const up = async () => {
    const runner = ds.createQueryRunner();
    try { await migration.up(runner); } finally { await runner.release(); }
  };

  beforeAll(async () => {
    const client = new Client(config!);
    await client.connect();
    try { await resetB5BTestSchema(client); } finally { await client.end(); }
    ds = new DataSource({
      type: 'postgres', host: config!.host, port: config!.port,
      username: config!.user, password: config!.password, database: config!.database,
      synchronize: false, entities: [],
    });
    await ds.initialize();

    // Minimal referenced tables, with the real column names/types used by the FKs.
    await ds.query('CREATE TABLE public."order" (id integer PRIMARY KEY)');
    await ds.query('CREATE TABLE public.product (id integer PRIMARY KEY)');
    await ds.query('CREATE TABLE public.pos_stock_location (id integer PRIMARY KEY)');
    await ds.query(`CREATE TABLE public.inventory_movement (
      id serial PRIMARY KEY, "productId" integer, delta integer,
      "referenceType" varchar(32), "referenceId" integer, "stockLocationId" integer,
      "balanceAfter" integer
    )`);
    await ds.query('INSERT INTO public."order" VALUES (1),(2)');
    await ds.query('INSERT INTO public.product VALUES (10),(11)');
    await ds.query('INSERT INTO public.pos_stock_location VALUES (20)');
    await ds.query('INSERT INTO public.inventory_movement (id) VALUES (30),(31),(32)');
  });

  beforeEach(async () => {
    if (!ds?.isInitialized) return;
    const [table] = await ds.query("SELECT to_regclass('public.pos_stock_allocation') AS name");
    if (table?.name) await ds.query('TRUNCATE TABLE public.pos_stock_allocation');
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  it('creates the allocation ledger, its FKs and unique indexes; rerunning is safe', async () => {
    await up();
    await up();
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_stock_allocation'))[0].n).toBe(0);
    const constraints = await ds.query(`
      SELECT conname, contype, confdeltype::text AS delete_action
      FROM pg_constraint WHERE conrelid = 'public.pos_stock_allocation'::regclass
    `);
    expect(constraints.map((x: any) => x.conname)).toEqual(expect.arrayContaining([
      'FK_pos_stock_allocation_order',
      'FK_pos_stock_allocation_product',
      'FK_pos_stock_allocation_location',
      'FK_pos_stock_allocation_deduction_movement',
      'FK_pos_stock_allocation_reversal_movement',
      'CK_pos_stock_allocation_location_mode',
      'CK_pos_stock_allocation_reversal_state',
    ]));
    const indexes = await ds.query(`
      SELECT indexname FROM pg_indexes
      WHERE schemaname='public' AND tablename='pos_stock_allocation'
    `);
    expect(indexes.map((x: any) => x.indexname)).toEqual(expect.arrayContaining([
      'UQ_pos_stock_allocation_order_product',
      'UQ_pos_stock_allocation_deduction_movement',
      'UQ_pos_stock_allocation_reversal_movement',
    ]));
  });

  it('accepts legacy-shared allocation and valid location-managed allocation', async () => {
    await up();
    await expect(ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (1,10,'legacy_shared',2,30) RETURNING id
    `)).resolves.toHaveLength(1);
    await expect(ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","stockLocationId","quantity","deductionMovementId")
      VALUES (2,11,'location_managed',20,1,31) RETURNING id
    `)).resolves.toHaveLength(1);
  });

  it('rejects duplicate order/product, reused movement, invalid mode/location pairing and zero quantity', async () => {
    await up();
    await ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (1,10,'legacy_shared',2,30)
    `);
    await expect(ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (1,10,'legacy_shared',1,31)
    `)).rejects.toThrow();
    await expect(ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (2,11,'legacy_shared',1,30)
    `)).rejects.toThrow();
    await expect(ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (2,11,'location_managed',1,31)
    `)).rejects.toThrow();
    await expect(ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (2,11,'legacy_shared',0,31)
    `)).rejects.toThrow();
  });

  it('requires reversal movement and timestamp together, and allows only one allocation to claim a reversal', async () => {
    await up();
    await ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (1,10,'legacy_shared',1,30)
    `);
    await expect(ds.query(`
      UPDATE public.pos_stock_allocation
      SET status='reversed', "reversalMovementId"=31
      WHERE "orderId"=1
    `)).rejects.toThrow();

    await ds.query(`
      UPDATE public.pos_stock_allocation
      SET status='reversed', "reversalMovementId"=31, "reversedAt"=now()
      WHERE "orderId"=1
    `);
    await ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","quantity","deductionMovementId")
      VALUES (2,11,'legacy_shared',1,32)
    `);
    await expect(ds.query(`
      UPDATE public.pos_stock_allocation
      SET status='reversed', "reversalMovementId"=31, "reversedAt"=now()
      WHERE "orderId"=2
    `)).rejects.toThrow();
  });

  it('protects referenced orders, products, locations and movements from deletion', async () => {
    await up();
    await ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode","stockLocationId","quantity","deductionMovementId")
      VALUES (1,10,'location_managed',20,1,30)
    `);
    await expect(ds.query('DELETE FROM public."order" WHERE id=1')).rejects.toThrow();
    await expect(ds.query('DELETE FROM public.product WHERE id=10')).rejects.toThrow();
    await expect(ds.query('DELETE FROM public.pos_stock_location WHERE id=20')).rejects.toThrow();
    await expect(ds.query('DELETE FROM public.inventory_movement WHERE id=30')).rejects.toThrow();
  });

  it('serializes concurrent cancellation reversals so stock is restored exactly once', async () => {
    await up();
    await ds.query(`
      UPDATE public.inventory_movement
      SET "productId"=10, delta=-2, "referenceType"='order', "referenceId"=1
      WHERE id=30
    `);
    await ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode",quantity,"deductionMovementId")
      VALUES (1,10,'legacy_shared',2,30)
    `);

    // Mirrors the production transaction contract: lock the allocation,
    // create one reversal movement, and mark the allocation reversed atomically.
    const reverse = () => ds.transaction(async (manager) => {
      const [allocation] = rowsOf(await manager.query(`
        SELECT id, quantity, status FROM public.pos_stock_allocation
        WHERE "orderId"=1 FOR UPDATE
      `));
      if (!allocation || allocation.status === 'reversed') return false;
      const [movement] = rowsOf(await manager.query(`
        INSERT INTO public.inventory_movement
          ("productId",delta,"referenceType","referenceId")
        VALUES (10,$1,'order',1) RETURNING id
      `, [allocation.quantity]));
      const updated = await manager.query(`
        UPDATE public.pos_stock_allocation
        SET status='reversed', "reversalMovementId"=$2, "reversedAt"=now()
        WHERE id=$1 AND status='active' RETURNING id
      `, [allocation.id, movement.id]);
      expect(rowsOf(updated)).toHaveLength(1);
      return true;
    });

    const outcomes = await Promise.all([reverse(), reverse()]);
    expect(outcomes.filter(Boolean)).toHaveLength(1);
    const [allocation] = await ds.query(`
      SELECT status, "reversalMovementId" FROM public.pos_stock_allocation WHERE "orderId"=1
    `);
    expect(allocation.status).toBe('reversed');
    const movements = await ds.query(`
      SELECT id, delta FROM public.inventory_movement
      WHERE "referenceType"='order' AND "referenceId"=1 AND delta > 0
    `);
    expect(movements).toHaveLength(1);
    expect(movements[0].delta).toBe(2);
    expect(Number(movements[0].id)).toBe(Number(allocation.reversalMovementId));
  });

  it('rolls back both reversal movement and allocation state when cancellation fails mid-transaction', async () => {
    await up();
    await ds.query(`
      UPDATE public.inventory_movement
      SET "productId"=10, delta=-2, "referenceType"='order', "referenceId"=1
      WHERE id=30
    `);
    await ds.query(`
      INSERT INTO public.pos_stock_allocation
        ("orderId","productId","stockMode",quantity,"deductionMovementId")
      VALUES (1,10,'legacy_shared',2,30)
    `);

    const [baseline] = await ds.query(`
      SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='order' AND "referenceId"=1 AND delta > 0
    `);

    await expect(ds.transaction(async (manager) => {
      const [allocation] = rowsOf(await manager.query(`
        SELECT id, quantity FROM public.pos_stock_allocation
        WHERE "orderId"=1 FOR UPDATE
      `));
      const [movement] = rowsOf(await manager.query(`
        INSERT INTO public.inventory_movement
          ("productId",delta,"referenceType","referenceId")
        VALUES (10,$1,'order',1) RETURNING id
      `, [allocation.quantity]));
      await manager.query(`
        UPDATE public.pos_stock_allocation
        SET status='reversed', "reversalMovementId"=$2, "reversedAt"=now()
        WHERE id=$1
      `, [allocation.id, movement.id]);
      throw new Error('simulated cancellation failure');
    })).rejects.toThrow('simulated cancellation failure');

    const [allocation] = await ds.query(`
      SELECT status, "reversalMovementId" FROM public.pos_stock_allocation WHERE "orderId"=1
    `);
    expect(allocation.status).toBe('active');
    expect(allocation.reversalMovementId).toBeNull();
    const [after] = await ds.query(`
      SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='order' AND "referenceId"=1 AND delta > 0
    `);
    expect(after.n).toBe(baseline.n);
  });

  it('does not backfill existing operational records and blocks destructive rollback', async () => {
    await up();
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_stock_allocation'))[0].n).toBe(0);
    await expect(migration.down()).rejects.toThrow('intentionally non-reversible');
    expect((await ds.query(`SELECT to_regclass('public.pos_stock_allocation') AS t`))[0].t)
      .toBe('pos_stock_allocation');
  });
});
