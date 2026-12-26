import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { AddPosLocationBootstrap1800006500000 } from '../database/migrations/1800006500000-AddPosLocationBootstrap';
import { ConfigurePosOnlineFulfilmentLocation1800009000000 } from '../database/migrations/1800009000000-ConfigurePosOnlineFulfilmentLocation';
import { AddPosLocationStockActivation1800013000000 } from '../database/migrations/1800013000000-AddPosLocationStockActivation';
import { PosStockService } from './pos-stock.service';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS Gate B location bootstrap and reconciliation: real PostgreSQL', () => {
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
      name varchar(120) NOT NULL DEFAULT 'Sample product',
      "isActive" boolean NOT NULL DEFAULT true,
      stock integer NOT NULL DEFAULT 0
    )`);
    await ds.query(`CREATE TABLE public.pos_outlet (
      id serial PRIMARY KEY, "workspaceId" integer NOT NULL REFERENCES public.operational_workspace(id),
      name varchar(120) NOT NULL DEFAULT 'Main outlet', status varchar(16) NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_location (
      id serial PRIMARY KEY, "outletId" integer NOT NULL REFERENCES public.pos_outlet(id),
      name varchar(120) NOT NULL DEFAULT 'Main store', code varchar(32) NOT NULL DEFAULT 'MAIN',
      type varchar(24) NOT NULL DEFAULT 'selling_floor', "isDefault" boolean NOT NULL DEFAULT true,
      status varchar(16) NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_balance (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      "stockLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id),
      quantity integer NOT NULL, "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("productId","stockLocationId")
    )`);
    await ds.query(`CREATE TABLE public."order" (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      status varchar(32) NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_allocation (
      id serial PRIMARY KEY, "orderId" integer NOT NULL, "productId" integer NOT NULL,
      "stockMode" varchar(24) NOT NULL, "stockLocationId" integer NULL
    )`);
    await ds.query(`CREATE TABLE public.order_return (
      id serial PRIMARY KEY, "orderId" integer NOT NULL, status varchar(24) NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.order_return_item (
      id serial PRIMARY KEY, "returnId" integer NOT NULL, "productId" integer NOT NULL
    )`);
    const runner = ds.createQueryRunner();
    try {
      await new AddPosLocationBootstrap1800006500000().up(runner);
      await new ConfigurePosOnlineFulfilmentLocation1800009000000().up(runner);
      await new AddPosLocationStockActivation1800013000000().up(runner);
    }
    finally { await runner.release(); }
    service = new PosStockService(ds, {} as any);
  });

  beforeEach(async () => {
    await ds.query(`TRUNCATE TABLE public.order_return_item, public.order_return, public.pos_stock_allocation, public."order",
      public.pos_product_stock_activation_event, public.pos_product_online_fulfilment_event, public.pos_stock_reconciliation_event,
      public.pos_product_stock_configuration, public.pos_stock_balance,
      public.pos_stock_location, public.pos_outlet, public.product,
      public.operational_workspace, public."user" RESTART IDENTITY CASCADE`);
    await ds.query('INSERT INTO public."user" (id) VALUES (1),(2),(3)');
    await ds.query('INSERT INTO public.operational_workspace (id) VALUES (10),(11)');
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  async function fixture(stock = 6) {
    const [product] = await ds.query(`INSERT INTO public.product ("sellerId","workspaceId",stock)
      VALUES (1,10,$1) RETURNING id`, [stock]);
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (10,'active') RETURNING id`);
    const [location] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    return { productId: Number(product.id), locationId: Number(location.id) };
  }

  it('returns only this workspace seller location configuration and balances', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, { productId, stockLocationId: locationId,
      operationKey: '123e4567-e89b-42d3-a456-426614174025' }, scope);
    const result = await service.locationStockOverview(1, scope);
    expect(result.locations).toEqual([expect.objectContaining({
      id: locationId, name: 'Main store', outletName: 'Main outlet', status: 'active',
    })]);
    expect(result.configurations).toEqual([expect.objectContaining({
      productId, productName: 'Sample product', status: 'prepared', productStock: 6,
      onlineFulfilmentLocationId: null,
      balances: [{ stockLocationId: locationId, quantity: 6 }],
    })]);
    expect((await service.locationStockOverview(1, { workspaceId: 11, delegated: false } as any)))
      .toMatchObject({ locations: [], configurations: [] });
  });

  it('bootstraps an explicit workspace product once and returns the same result on retry', async () => {
    const { productId, locationId } = await fixture(6);
    const body = { productId, stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174010' };
    const first = await service.bootstrapLocation(1, 2, body, scope);
    const replay = await service.bootstrapLocation(1, 2, body, scope);
    expect(first).toMatchObject({ idempotentReplay: false, configurationStatus: 'prepared', quantity: 6 });
    expect(replay).toMatchObject({ idempotentReplay: true, configurationStatus: 'prepared', quantity: 6 });
    expect((await ds.query('SELECT status FROM public.pos_product_stock_configuration WHERE "productId"=$1', [productId]))[0].status).toBe('prepared');
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1', [productId]))[0].quantity).toBe(6);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_stock_reconciliation_event WHERE "productId"=$1', [productId]))[0].n).toBe(1);
  });

  it('selects an explicit online fulfilment location without activating the prepared product', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, {
      productId, stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174018',
    }, scope);
    const result = await service.setOnlineFulfilmentLocation(1, 2, {
      productId, stockLocationId: locationId,
    }, scope);
    expect(result).toMatchObject({ productId, onlineFulfilmentLocationId: locationId, activated: false });
    expect((await ds.query('SELECT status,"onlineFulfilmentLocationId" FROM public.pos_product_stock_configuration WHERE "productId"=$1',
      [productId]))[0]).toMatchObject({ status: 'prepared', onlineFulfilmentLocationId: locationId });
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_product_online_fulfilment_event WHERE "productId"=$1',
      [productId]))[0].n).toBe(1);
  });

  it('activates only a reconciled prepared product with an active online fulfilment location and is idempotent', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, { productId, stockLocationId: locationId,
      operationKey: '123e4567-e89b-42d3-a456-426614174021' }, scope);
    await expect(service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174022' }, scope)).rejects.toThrow(/fulfilment location/i);
    await service.setOnlineFulfilmentLocation(1, 2, { productId, stockLocationId: locationId }, scope);
    await expect(service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174026' }, scope)).rejects.toThrow(/successful stock reconciliation/i);
    const reconciliation = await service.reconcileLocation(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174027' }, scope);
    expect(reconciliation).toMatchObject({ consistent: true, productStock: 6, locationTotal: 6 });
    const first = await service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174022' }, scope);
    const replay = await service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174022' }, scope);
    expect(first).toMatchObject({ idempotentReplay: false, activated: true, productId, onlineFulfilmentLocationId: locationId, quantity: 6 });
    expect(replay).toMatchObject({ idempotentReplay: true, activated: true, productId });
    expect((await ds.query('SELECT status FROM public.pos_product_stock_configuration WHERE "productId"=$1', [productId]))[0].status).toBe('active');
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_product_stock_activation_event WHERE "productId"=$1', [productId]))[0].n).toBe(1);
  });

  it('blocks activation while an unallocated legacy order is still open', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, { productId, stockLocationId: locationId,
      operationKey: '123e4567-e89b-42d3-a456-426614174028' }, scope);
    await service.setOnlineFulfilmentLocation(1, 2, { productId, stockLocationId: locationId }, scope);
    await service.reconcileLocation(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174029' }, scope);
    const [order] = await ds.query(`INSERT INTO public."order" ("productId",status)
      VALUES ($1,'preparing') RETURNING id`, [productId]);
    await expect(service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174030' }, scope)).rejects.toThrow(/legacy order/i);
    await ds.query(`UPDATE public."order" SET status='completed' WHERE id=$1`, [order.id]);
    const result = await service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174031' }, scope);
    expect(result).toMatchObject({ activated: true, productId });
  });

  it('blocks activation while an unallocated legacy return is awaiting physical inspection', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, { productId, stockLocationId: locationId,
      operationKey: '123e4567-e89b-42d3-a456-426614174032' }, scope);
    await service.setOnlineFulfilmentLocation(1, 2, { productId, stockLocationId: locationId }, scope);
    await service.reconcileLocation(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174033' }, scope);
    const [order] = await ds.query(`INSERT INTO public."order" ("productId",status)
      VALUES ($1,'completed') RETURNING id`, [productId]);
    const [ret] = await ds.query(`INSERT INTO public.order_return ("orderId",status)
      VALUES ($1,'received') RETURNING id`, [order.id]);
    await ds.query(`INSERT INTO public.order_return_item ("returnId","productId") VALUES ($1,$2)`, [ret.id, productId]);
    await expect(service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174034' }, scope)).rejects.toThrow(/legacy return/i);
    await ds.query(`UPDATE public.order_return SET status='rejected' WHERE id=$1`, [ret.id]);
    const result = await service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174035' }, scope);
    expect(result).toMatchObject({ activated: true, productId });
  });

  it('refuses activation when Product.stock and location balances do not reconcile', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, { productId, stockLocationId: locationId,
      operationKey: '123e4567-e89b-42d3-a456-426614174023' }, scope);
    await service.setOnlineFulfilmentLocation(1, 2, { productId, stockLocationId: locationId }, scope);
    await ds.query('UPDATE public.product SET stock=7 WHERE id=$1', [productId]);
    await expect(service.activateLocationProduct(1, 2, { productId,
      operationKey: '123e4567-e89b-42d3-a456-426614174024' }, scope)).rejects.toThrow(/not reconciled/i);
    expect((await ds.query('SELECT status FROM public.pos_product_stock_configuration WHERE "productId"=$1', [productId]))[0].status).toBe('prepared');
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_product_stock_activation_event WHERE "productId"=$1', [productId]))[0].n).toBe(0);
  });

  it('rejects a product outside the authenticated workspace without creating configuration or balance', async () => {
    const { productId, locationId } = await fixture(6);
    await expect(service.bootstrapLocation(1, 2, {
      productId, stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174011',
    }, { workspaceId: 11, delegated: false } as any)).rejects.toThrow();
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_product_stock_configuration'))[0].n).toBe(0);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_stock_balance'))[0].n).toBe(0);
  });

  it('rejects a location whose outlet belongs to another workspace', async () => {
    const { productId } = await fixture(6);
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (11,'active') RETURNING id`);
    const [location] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    await expect(service.bootstrapLocation(1, 2, {
      productId, stockLocationId: Number(location.id), operationKey: '123e4567-e89b-42d3-a456-426614174012',
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_product_stock_configuration'))[0].n).toBe(0);
  });

  it('records a mismatch without silently changing Product.stock or location balances', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, {
      productId, stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174013',
    }, scope);
    await ds.query('UPDATE public.product SET stock=7 WHERE id=$1', [productId]);
    const result = await service.reconcileLocation(1, 2, {
      productId, operationKey: '123e4567-e89b-42d3-a456-426614174014',
    }, scope);
    expect(result).toMatchObject({ consistent: false, productStock: 7, locationTotal: 6, delta: 1 });
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(7);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1', [productId]))[0].quantity).toBe(6);
    expect((await ds.query(`SELECT outcome FROM public.pos_stock_reconciliation_event
      WHERE "productId"=$1 AND "eventType"='reconcile'`, [productId]))[0].outcome).toBe('mismatch');
  });

  it('marks a matching quantity as inconsistent when its outlet no longer belongs to the workspace', async () => {
    const { productId, locationId } = await fixture(6);
    await service.bootstrapLocation(1, 2, {
      productId, stockLocationId: locationId, operationKey: '123e4567-e89b-42d3-a456-426614174016',
    }, scope);
    await ds.query('UPDATE public.pos_outlet SET "workspaceId"=11 WHERE id=(SELECT "outletId" FROM public.pos_stock_location WHERE id=$1)', [locationId]);
    const result = await service.reconcileLocation(1, 2, {
      productId, operationKey: '123e4567-e89b-42d3-a456-426614174017',
    }, scope);
    expect(result).toMatchObject({ consistent: false, productStock: 6, locationTotal: 6, invalidLocationCount: 1, delta: 0 });
  });

  it('does not bootstrap a legacy product without an explicit workspace', async () => {
    const [product] = await ds.query(`INSERT INTO public.product ("sellerId","workspaceId",stock)
      VALUES (1,NULL,4) RETURNING id`);
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (10,'active') RETURNING id`);
    const [location] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    await expect(service.bootstrapLocation(1, 2, {
      productId: Number(product.id), stockLocationId: Number(location.id),
      operationKey: '123e4567-e89b-42d3-a456-426614174015',
    }, scope)).rejects.toThrow();
    expect((await ds.query('SELECT count(*)::int AS n FROM public.pos_product_stock_configuration'))[0].n).toBe(0);
  });
});
