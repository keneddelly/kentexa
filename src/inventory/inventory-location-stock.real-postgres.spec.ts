import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { AddPosLocationBootstrap1800006500000 } from '../database/migrations/1800006500000-AddPosLocationBootstrap';
import { ConfigurePosOnlineFulfilmentLocation1800009000000 } from '../database/migrations/1800009000000-ConfigurePosOnlineFulfilmentLocation';
import { InventoryService } from './inventory.service';
import { InventoryMovementReason } from './entities/inventory-movement.entity';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS Gate D online fulfilment stock deduction: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  let inventory: InventoryService;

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
      name varchar(120) NOT NULL, stock integer NOT NULL DEFAULT 0, "isAvailable" boolean NOT NULL DEFAULT true,
      "updatedAt" timestamptz NOT NULL DEFAULT now()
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
      await new ConfigurePosOnlineFulfilmentLocation1800009000000().up(runner);
    } finally { await runner.release(); }
    inventory = new InventoryService(ds);
  });

  beforeEach(async () => {
    await ds.query(`TRUNCATE TABLE public.pos_stock_reconciliation_event,
      public.pos_product_stock_configuration, public.inventory_movement,
      public.pos_stock_balance, public.pos_stock_location, public.pos_outlet,
      public.product, public.operational_workspace, public."user" RESTART IDENTITY CASCADE`);
    await ds.query('INSERT INTO public."user" (id) VALUES (1),(2)');
    await ds.query('INSERT INTO public.operational_workspace (id) VALUES (10)');
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  async function fixture(productStock = 10, locationStock = [6,4]) {
    const [product] = await ds.query(`INSERT INTO public.product ("sellerId","workspaceId",name,stock)
      VALUES (1,10,'Online fulfilment test item',$1) RETURNING id`, [productStock]);
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (10,'active') RETURNING id`);
    const [a] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    const [b] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    await ds.query(`INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
      VALUES ($1,$2,$3),($1,$4,$5)`, [product.id, a.id, locationStock[0], b.id, locationStock[1]]);
    await ds.query(`INSERT INTO public.pos_product_stock_configuration
      ("productId","workspaceId",status,"sourceStockSnapshot","preparedByUserId","onlineFulfilmentLocationId")
      VALUES ($1,10,'active',$2,2,$3)`, [product.id, productStock, a.id]);
    return { productId: Number(product.id), locationId: Number(a.id), otherLocationId: Number(b.id) };
  }

  it('deducts the exact configured location and compatibility total with one movement', async () => {
    const { productId, locationId, otherLocationId } = await fixture();
    const result = await ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -3, InventoryMovementReason.KENTEXA_ONLINE, locationId, 10,
      { referenceType: 'order', referenceId: 9001, userId: 2, manager },
    ));
    expect(result).toMatchObject({ soldOut: false, movement: {
      delta: -3, referenceType: 'order', referenceId: 9001, stockLocationId: locationId,
      locationBalanceAfter: 3, balanceAfter: 7,
    } });
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(7);
    const balances = await ds.query('SELECT "stockLocationId",quantity FROM public.pos_stock_balance WHERE "productId"=$1 ORDER BY "stockLocationId"', [productId]);
    expect(balances.map((x: any) => Number(x.quantity))).toEqual([3,4]);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(1);
    expect(otherLocationId).toBeGreaterThan(locationId);
  });

  it('rejects a different location from the configured online fulfilment location', async () => {
    const { productId, otherLocationId } = await fixture();
    await expect(ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -1, InventoryMovementReason.KENTEXA_ONLINE, otherLocationId, 10,
      { referenceType: 'order', referenceId: 9002, userId: 2, manager },
    ))).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });

  it('rejects stock drift instead of silently mutating one side of the ledger', async () => {
    const { productId, locationId } = await fixture();
    await ds.query('UPDATE public.product SET stock=11 WHERE id=$1', [productId]);
    await expect(ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -1, InventoryMovementReason.KENTEXA_ONLINE, locationId, 10,
      { referenceType: 'order', referenceId: 9003, userId: 2, manager },
    ))).rejects.toThrow();
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2', [productId, locationId]))[0].quantity).toBe(6);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });

  it('rolls back location, product and movement when the surrounding order transaction fails', async () => {
    const { productId, locationId } = await fixture();
    await expect(ds.transaction(async (manager) => {
      await inventory.adjustStockAtLocationWithMovement(
        productId, -2, InventoryMovementReason.KENTEXA_ONLINE, locationId, 10,
        { referenceType: 'order', referenceId: 9004, userId: 2, manager },
      );
      throw new Error('simulate later allocation failure');
    })).rejects.toThrow('simulate later allocation failure');
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2', [productId, locationId]))[0].quantity).toBe(6);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });

  it('marks the product unavailable when the last unit across all locations is sold', async () => {
    const { productId, locationId } = await fixture(6, [6,0]);
    const result = await ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -6, InventoryMovementReason.KENTEXA_ONLINE, locationId, 10,
      { referenceType: 'order', referenceId: 9005, userId: 2, manager },
    ));
    expect(result.soldOut).toBe(true);
    expect((await ds.query('SELECT stock,"isAvailable" FROM public.product WHERE id=$1', [productId]))[0])
      .toMatchObject({ stock: 0, isAvailable: false });
  });
  it('deducts a POS sale from the cashier-selected active location, even when it is not the online fulfilment location', async () => {
    const { productId, otherLocationId } = await fixture(10, [6,4]);
    const result = await ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -2, InventoryMovementReason.LOCAL_POS, otherLocationId, 10,
      { referenceType: 'sale', referenceId: 9101, userId: 2, manager, allowAnyActiveLocation: true },
    ));
    expect(result.movement).toMatchObject({
      delta: -2, referenceType: 'sale', referenceId: 9101,
      stockLocationId: otherLocationId, locationBalanceAfter: 2, balanceAfter: 8,
    });
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(8);
    const balances = await ds.query('SELECT "stockLocationId",quantity FROM public.pos_stock_balance WHERE "productId"=$1 ORDER BY "stockLocationId"', [productId]);
    expect(balances.map((x: any) => Number(x.quantity))).toEqual([6,2]);
    expect((await ds.query(`SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='sale' AND "referenceId"=9101 AND "stockLocationId"=$1`, [otherLocationId]))[0].n).toBe(1);
  });

  it('rejects a POS sale when the cashier-selected location does not have enough stock', async () => {
    const { productId, otherLocationId } = await fixture(10, [6,4]);
    await expect(ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -5, InventoryMovementReason.LOCAL_POS, otherLocationId, 10,
      { referenceType: 'sale', referenceId: 9102, userId: 2, manager, allowAnyActiveLocation: true },
    ))).rejects.toThrow(/Insufficient stock at the selected POS stock location/);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2', [productId, otherLocationId]))[0].quantity).toBe(4);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });

  it('floors an offline POS oversell at the selected location and records only actual stock movement', async () => {
    const { productId, otherLocationId } = await fixture(10, [6,4]);
    const result = await ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -7, InventoryMovementReason.LOCAL_POS, otherLocationId, 10,
      { referenceType: 'sale', referenceId: 9103, userId: 2, manager,
        allowAnyActiveLocation: true, floorAtZero: true },
    ));
    expect(result.movement).toMatchObject({
      delta: -4, stockLocationId: otherLocationId, locationBalanceAfter: 0, balanceAfter: 6,
    });
    expect(result.movement.note).toMatch(/Imeuzwa nje ya mtandao: 3/);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(6);
    expect((await ds.query(
      'SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2',
      [productId, otherLocationId],
    ))[0].quantity).toBe(0);
  });

  it('records zero actual deduction when an offline sale finds the selected location empty', async () => {
    const { productId, otherLocationId } = await fixture(6, [6,0]);
    const result = await ds.transaction((manager) => inventory.adjustStockAtLocationWithMovement(
      productId, -3, InventoryMovementReason.LOCAL_POS, otherLocationId, 10,
      { referenceType: 'sale', referenceId: 9104, userId: 2, manager,
        allowAnyActiveLocation: true, floorAtZero: true },
    ));
    expect(result.movement).toMatchObject({
      delta: 0, stockLocationId: otherLocationId, locationBalanceAfter: 0, balanceAfter: 6,
    });
    expect(result.movement.note).toMatch(/Imeuzwa nje ya mtandao: 3/);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(6);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(1);
  });

  it('rolls back a POS sale location deduction and movement when a later sale item fails', async () => {
    const { productId, locationId } = await fixture(10, [6,4]);
    await expect(ds.transaction(async (manager) => {
      await inventory.adjustStockAtLocationWithMovement(
        productId, -2, InventoryMovementReason.LOCAL_POS, locationId, 10,
        { referenceType: 'sale', referenceId: 9103, userId: 2, manager, allowAnyActiveLocation: true },
      );
      throw new Error('simulate later POS basket item failure');
    })).rejects.toThrow('simulate later POS basket item failure');
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(10);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2', [productId, locationId]))[0].quantity).toBe(6);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });
});
