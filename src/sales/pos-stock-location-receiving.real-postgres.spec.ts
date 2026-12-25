import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { AddPosLocationBootstrap1800006000000 } from '../database/migrations/1800006000000-AddPosLocationBootstrap';
import { AddPosLocationReceiving1800007000000 } from '../database/migrations/1800007000000-AddPosLocationReceiving';
import { PosStockService } from './pos-stock.service';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS Gate C1 location receiving: real PostgreSQL', () => {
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
      id serial PRIMARY KEY, "sellerId" integer NOT NULL,
      "workspaceId" integer NULL, name varchar(120) NOT NULL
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
      await new AddPosLocationBootstrap1800006000000().up(runner);
      await new AddPosLocationReceiving1800007000000().up(runner);
    } finally { await runner.release(); }
    service = new PosStockService(ds, {} as any);
  });

  beforeEach(async () => {
    await ds.query(`TRUNCATE TABLE public.pos_location_stock_receipt_item,
      public.pos_location_stock_receipt, public.inventory_movement,
      public.pos_supplier, public.pos_stock_balance, public.pos_product_stock_configuration,
      public.pos_stock_location, public.pos_outlet, public.product,
      public.operational_workspace, public."user" RESTART IDENTITY CASCADE`);
    await ds.query('INSERT INTO public."user" (id) VALUES (1),(2),(3)');
    await ds.query('INSERT INTO public.operational_workspace (id) VALUES (10),(11)');
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  async function fixture(status = 'active') {
    const [product] = await ds.query(`INSERT INTO public.product
      ("sellerId","workspaceId",name,stock,"costPrice") VALUES (1,10,'Sample item',5,100) RETURNING id`);
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (10,'active') RETURNING id`);
    const [location] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    await ds.query(`INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
      VALUES ($1,$2,5)`, [product.id, location.id]);
    await ds.query(`INSERT INTO public.pos_product_stock_configuration
      ("productId","workspaceId",status,"sourceStockSnapshot","preparedByUserId")
      VALUES ($1,10,$2,5,2)`, [product.id, status]);
    return { productId: Number(product.id), locationId: Number(location.id) };
  }

  it('commits product total, location balance, receipt item and movement atomically', async () => {
    const { productId, locationId } = await fixture();
    const result = await service.receiveAtLocation(1, 2, {
      stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174020',
      items: [{ productId, qty: 3, unitCost: 150 }],
    }, scope);
    expect(result).toMatchObject({ idempotentReplay: false, total: 450, items: [{ productId, qty: 3 }] });
    expect((await ds.query('SELECT stock,"costPrice" FROM public.product WHERE id=$1', [productId]))[0])
      .toMatchObject({ stock: 8, costPrice: '150.00' });
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1', [productId]))[0].quantity).toBe(8);
    const [movement] = await ds.query(`SELECT delta,reason,"referenceType","referenceId","stockLocationId",
      "locationBalanceAfter","balanceAfter" FROM public.inventory_movement`);
    expect(movement).toMatchObject({
      delta: 3, reason: 'purchase', referenceType: 'pos_location_receipt',
      referenceId: result.id, stockLocationId: locationId, locationBalanceAfter: 8, balanceAfter: 8,
    });
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_location_stock_receipt_item'))[0].n).toBe(1);
  });

  it('replays the same operation exactly once and conflicts on changed payload', async () => {
    const { productId, locationId } = await fixture();
    const body = {
      stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174021',
      items: [{ productId, qty: 2, unitCost: 100 }],
    };
    const first = await service.receiveAtLocation(1, 2, body, scope);
    const replay = await service.receiveAtLocation(1, 2, body, scope);
    expect(first.id).toBe(replay.id);
    expect(replay.idempotentReplay).toBe(true);
    await expect(service.receiveAtLocation(1, 2, {
      ...body, items: [{ productId, qty: 3, unitCost: 100 }],
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(7);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(1);
  });

  it('serializes concurrent duplicate requests and posts one receipt and movement', async () => {
    const { productId, locationId } = await fixture();
    const body = {
      stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174022',
      items: [{ productId, qty: 4, unitCost: 50 }],
    };
    const results = await Promise.all([
      service.receiveAtLocation(1, 2, body, scope),
      service.receiveAtLocation(1, 2, body, scope),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(9);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_location_stock_receipt'))[0].n).toBe(1);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(1);
  });

  it('rejects prepared products and leaves stock untouched', async () => {
    const { productId, locationId } = await fixture('prepared');
    await expect(service.receiveAtLocation(1, 2, {
      stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174023',
      items: [{ productId, qty: 2, unitCost: 10 }],
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(5);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_location_stock_receipt'))[0].n).toBe(0);
  });

  it('rolls back the entire multi-product receipt when a later product is not owned', async () => {
    const first = await fixture();
    const [other] = await ds.query(`INSERT INTO public.product
      ("sellerId","workspaceId",name,stock) VALUES (3,10,'Other seller item',2) RETURNING id`);
    await ds.query(`INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
      VALUES ($1,$2,2)`, [other.id, first.locationId]);
    await ds.query(`INSERT INTO public.pos_product_stock_configuration
      ("productId","workspaceId",status,"sourceStockSnapshot","preparedByUserId")
      VALUES ($1,10,'active',2,2)`, [other.id]);
    await expect(service.receiveAtLocation(1, 2, {
      stockLocationId: first.locationId, operationKey: '123e4567-e89b-42d3-a456-426614174024',
      items: [{ productId: first.productId, qty: 2, unitCost: 100 }, { productId: Number(other.id), qty: 1, unitCost: 100 }],
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [first.productId]))[0].stock).toBe(5);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1', [first.productId]))[0].quantity).toBe(5);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_location_stock_receipt'))[0].n).toBe(0);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });

  it('rejects locations outside the active workspace', async () => {
    const { productId } = await fixture();
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (11,'active') RETURNING id`);
    const [location] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    await expect(service.receiveAtLocation(1, 2, {
      stockLocationId: Number(location.id), operationKey: '123e4567-e89b-42d3-a456-426614174025',
      items: [{ productId, qty: 1, unitCost: 0 }],
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(5);
  });
});
