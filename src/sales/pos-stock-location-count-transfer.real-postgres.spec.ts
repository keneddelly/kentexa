import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { AddPosLocationBootstrap1800006500000 } from '../database/migrations/1800006500000-AddPosLocationBootstrap';
import { AddPosLocationReceiving1800007000000 } from '../database/migrations/1800007000000-AddPosLocationReceiving';
import { AddPosLocationCountsAndTransfers1800008000000 } from '../database/migrations/1800008000000-AddPosLocationCountsAndTransfers';
import { PosStockService } from './pos-stock.service';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS Gate C2/C3 location counts and transfers: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  let service: PosStockService;
  const scope = { workspaceId: 10, delegated: false } as any;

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
    await ds.query('CREATE TABLE public."user" (id integer PRIMARY KEY)');
    await ds.query('CREATE TABLE public.operational_workspace (id integer PRIMARY KEY)');
    await ds.query(`CREATE TABLE public.product (
      id serial PRIMARY KEY, "sellerId" integer NOT NULL REFERENCES public."user"(id),
      "workspaceId" integer REFERENCES public.operational_workspace(id),
      name varchar(120) NOT NULL, stock integer NOT NULL DEFAULT 0,
      "costPrice" numeric(14,2) NULL, "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await ds.query(`CREATE TABLE public.pos_outlet (
      id serial PRIMARY KEY, "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id),
      status varchar(16) NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_location (
      id serial PRIMARY KEY, "outletId" integer NOT NULL REFERENCES public.pos_outlet(id),
      status varchar(16) NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_balance (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      "stockLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id),
      quantity integer NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("productId","stockLocationId")
    )`);
    await ds.query(`CREATE TABLE public.pos_supplier (
      id serial PRIMARY KEY, "sellerId" integer NOT NULL, "workspaceId" integer NULL,
      name varchar(120) NOT NULL
    )`);
    await ds.query(`CREATE TYPE public.inventory_movement_reason_enum AS ENUM
      ('purchase','local_pos','kentexa_online','manual','return','damaged','adjustment','order_cancelled')`);
    await ds.query(`CREATE TABLE public.inventory_movement (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      delta integer NOT NULL, reason public.inventory_movement_reason_enum NOT NULL,
      "referenceType" varchar NULL, "referenceId" integer,
      "stockLocationId" integer REFERENCES public.pos_stock_location(id),
      "locationBalanceAfter" integer, "balanceAfter" integer NOT NULL,
      note varchar, "createdByUserId" integer REFERENCES public."user"(id),
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    const runner = ds.createQueryRunner();
    try {
      await new AddPosLocationBootstrap1800006500000().up(runner);
      await new AddPosLocationReceiving1800007000000().up(runner);
      await new AddPosLocationCountsAndTransfers1800008000000().up(runner);
    } finally { await runner.release(); }
    service = new PosStockService(ds, {} as any);
  });

  beforeEach(async () => {
    await ds.query(`TRUNCATE TABLE public.pos_stock_transfer,
      public.pos_location_stock_count_item, public.pos_location_stock_count,
      public.pos_location_stock_receipt_item, public.pos_location_stock_receipt,
      public.pos_stock_reconciliation_event, public.pos_product_stock_configuration,
      public.inventory_movement, public.pos_supplier, public.pos_stock_balance,
      public.pos_stock_location, public.pos_outlet, public.product,
      public.operational_workspace, public."user" RESTART IDENTITY CASCADE`);
    await ds.query('INSERT INTO public."user" (id) VALUES (1),(2),(3)');
    await ds.query('INSERT INTO public.operational_workspace (id) VALUES (10),(11)');
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  async function fixture() {
    const [product] = await ds.query(`INSERT INTO public.product
      ("sellerId","workspaceId",name,stock) VALUES (1,10,'Sample item',10) RETURNING id`);
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (10,'active') RETURNING id`);
    const [a] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    const [b] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    await ds.query(`INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
      VALUES ($1,$2,6),($1,$3,4)`, [product.id, a.id, b.id]);
    await ds.query(`INSERT INTO public.pos_product_stock_configuration
      ("productId","workspaceId",status,"sourceStockSnapshot","preparedByUserId")
      VALUES ($1,10,'active',10,2)`, [product.id]);
    return { productId: Number(product.id), sourceId: Number(a.id), destinationId: Number(b.id) };
  }

  it('counts a location and adjusts the compatibility product total by the exact delta', async () => {
    const { productId, sourceId } = await fixture();
    const body = {
      stockLocationId: sourceId, operationKey: '123e4567-e89b-42d3-a456-426614174030',
      reason: 'Monthly physical count', items: [{ productId, counted: 8 }],
    };
    const result = await service.countAtLocation(1, 2, body, scope);
    const replay = await service.countAtLocation(1, 2, body, scope);
    expect(result).toMatchObject({ idempotentReplay: false, items: [{ previous: 6, counted: 8, delta: 2 }] });
    expect(replay).toMatchObject({ id: result.id, idempotentReplay: true });
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(12);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2',
      [productId, sourceId]))[0].quantity).toBe(8);
    expect((await ds.query('SELECT delta,"referenceType" FROM public.inventory_movement'))[0])
      .toMatchObject({ delta: 2, referenceType: 'pos_location_count' });
  });

  it('rejects a reused count key with a changed payload and leaves the first count intact', async () => {
    const { productId, sourceId } = await fixture();
    const body = {
      stockLocationId: sourceId, operationKey: '123e4567-e89b-42d3-a456-426614174031',
      reason: 'Physical count', items: [{ productId, counted: 8 }],
    };
    await service.countAtLocation(1, 2, body, scope);
    await expect(service.countAtLocation(1, 2, {
      ...body, items: [{ productId, counted: 9 }],
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(12);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(1);
  });

  it('transfers stock with paired movements and no change to Product.stock', async () => {
    const { productId, sourceId, destinationId } = await fixture();
    const body = {
      productId, sourceLocationId: sourceId, destinationLocationId: destinationId, quantity: 3,
      operationKey: '123e4567-e89b-42d3-a456-426614174032',
    };
    const first = await service.transferAtLocation(1, 2, body, scope);
    const replay = await service.transferAtLocation(1, 2, body, scope);
    expect(first).toMatchObject({ idempotentReplay: false });
    expect(replay).toMatchObject({ id: first.id, idempotentReplay: true });
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    const balances = await ds.query('SELECT "stockLocationId",quantity FROM public.pos_stock_balance WHERE "productId"=$1 ORDER BY "stockLocationId"', [productId]);
    expect(balances.map((x: any) => Number(x.quantity))).toEqual([3,7]);
    const movements = await ds.query(`SELECT delta,"referenceType" FROM public.inventory_movement ORDER BY id`);
    expect(movements.map((x: any) => Number(x.delta))).toEqual([-3,3]);
    expect(movements.every((x: any) => x.referenceType === 'pos_stock_transfer')).toBe(true);
  });

  it('rejects insufficient source stock without creating transfer or movement records', async () => {
    const { productId, sourceId, destinationId } = await fixture();
    await expect(service.transferAtLocation(1, 2, {
      productId, sourceLocationId: sourceId, destinationLocationId: destinationId, quantity: 7,
      operationKey: '123e4567-e89b-42d3-a456-426614174033',
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_stock_transfer'))[0].n).toBe(0);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });

  it('rejects a reused transfer key with a changed payload and preserves the original transfer', async () => {
    const { productId, sourceId, destinationId } = await fixture();
    const body = {
      productId, sourceLocationId: sourceId, destinationLocationId: destinationId, quantity: 2,
      operationKey: '123e4567-e89b-42d3-a456-426614174035',
    };
    await service.transferAtLocation(1, 2, body, scope);
    await expect(service.transferAtLocation(1, 2, { ...body, quantity: 3 }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    const balances = await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 ORDER BY "stockLocationId"', [productId]);
    expect(balances.map((x: any) => Number(x.quantity))).toEqual([4, 6]);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_stock_transfer'))[0].n).toBe(1);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(2);
  });

  it('serializes concurrent duplicate transfer requests and records one paired movement', async () => {
    const { productId, sourceId, destinationId } = await fixture();
    const body = {
      productId, sourceLocationId: sourceId, destinationLocationId: destinationId, quantity: 2,
      operationKey: '123e4567-e89b-42d3-a456-426614174036',
    };
    const results = await Promise.all([
      service.transferAtLocation(1, 2, body, scope),
      service.transferAtLocation(1, 3, body, scope),
    ]);
    expect(results.filter((x) => x.idempotentReplay === false)).toHaveLength(1);
    expect(results.filter((x) => x.idempotentReplay === true)).toHaveLength(1);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    const balances = await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 ORDER BY "stockLocationId"', [productId]);
    expect(balances.map((x: any) => Number(x.quantity))).toEqual([4, 6]);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_stock_transfer'))[0].n).toBe(1);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(2);
  });

  it('rejects a count when product and location totals have drifted', async () => {
    const { productId, sourceId } = await fixture();
    await ds.query('UPDATE public.product SET stock=11 WHERE id=$1', [productId]);
    await expect(service.countAtLocation(1, 2, {
      stockLocationId: sourceId, operationKey: '123e4567-e89b-42d3-a456-426614174034',
      reason: 'Drift check', items: [{ productId, counted: 8 }],
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_location_stock_count'))[0].n).toBe(0);
  });
});
