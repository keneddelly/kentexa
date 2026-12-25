import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { PosStockAllocation } from '../inventory/entities/pos-stock-allocation.entity';
import { OrdersService } from './orders.service';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS order stock-allocation reversal: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  const service: any = Object.create(OrdersService.prototype);

  beforeAll(async () => {
    const client = new Client(config!);
    await client.connect();
    try { await resetB5BTestSchema(client); } finally { await client.end(); }

    ds = new DataSource({
      type: 'postgres',
      host: config!.host,
      port: config!.port,
      username: config!.user,
      password: config!.password,
      database: config!.database,
      synchronize: false,
      entities: [PosStockAllocation],
    });
    await ds.initialize();

    await ds.query(`CREATE TYPE public.inventory_movement_reason_enum AS ENUM
      ('purchase','local_pos','kentexa_online','manual','return','damaged','adjustment','order_cancelled')`);
    await ds.query(`CREATE TABLE public.product (
      id integer PRIMARY KEY, stock integer NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await ds.query('CREATE TABLE public.pos_stock_location (id integer PRIMARY KEY)');
    await ds.query(`CREATE TABLE public.inventory_movement (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      delta integer NOT NULL, reason public.inventory_movement_reason_enum NOT NULL,
      "referenceType" varchar NOT NULL, "referenceId" integer,
      "stockLocationId" integer REFERENCES public.pos_stock_location(id),
      "locationBalanceAfter" integer, "balanceAfter" integer NOT NULL,
      note text, "createdByUserId" integer,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_balance (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      "stockLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id),
      quantity integer NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("productId","stockLocationId")
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_allocation (
      id serial PRIMARY KEY, "orderId" integer NOT NULL, "productId" integer NOT NULL,
      "stockMode" varchar(24) NOT NULL, "stockLocationId" integer,
      quantity integer NOT NULL, "deductionMovementId" integer NOT NULL,
      "reversalMovementId" integer, status varchar(24) NOT NULL DEFAULT 'active',
      "reversedAt" timestamptz, "reversalError" text,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await ds.query(`CREATE TABLE public."order" (
      id integer PRIMARY KEY, status varchar(32) NOT NULL, "buyerId" integer NOT NULL,
      "productId" integer, quantity integer NOT NULL, "sellerId" integer,
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    service.repo = { manager: ds.manager };
    service.productsService = { decreaseStock: jest.fn() };
    service.commerceProfiles = { findForUserByType: jest.fn() };
    service.activityEvents = { record: jest.fn() };
  });

  beforeEach(async () => {
    await ds.query(`TRUNCATE TABLE public."order", public.pos_stock_allocation, public.pos_stock_balance,
      public.inventory_movement, public.pos_stock_location, public.product RESTART IDENTITY CASCADE`);
    await ds.query('INSERT INTO public.product (id,stock) VALUES (4,8)');
    await ds.query(`INSERT INTO public."order" (id,status,"buyerId","productId",quantity,"sellerId")
      VALUES (9,'pending_payment',1,4,2,NULL)`);
    await ds.query('INSERT INTO public.pos_stock_location (id) VALUES (20)');
    await ds.query(`INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
      VALUES (4,20,3)`);
    await ds.query(`INSERT INTO public.inventory_movement
      ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
       "locationBalanceAfter","balanceAfter","createdByUserId")
      VALUES (4,-2,'kentexa_online','order',9,20,3,8,1)`);
    await ds.query(`INSERT INTO public.pos_stock_allocation
      ("orderId","productId","stockMode","stockLocationId",quantity,"deductionMovementId",status)
      VALUES (9,4,'location_managed',20,2,1,'active')`);
  });

  afterAll(async () => { if (ds?.isInitialized) await ds.destroy(); });

  it('serializes concurrent retries and restores the original location exactly once', async () => {
    const reverse = () => ds.transaction(manager =>
      service.reverseOrderStockAllocation(manager, 9, 1));
    const results = await Promise.all([reverse(), reverse()]);
    expect(results).toEqual([true, true]);

    expect((await ds.query('SELECT stock FROM public.product WHERE id=4'))[0].stock).toBe(10);
    expect((await ds.query(`SELECT quantity FROM public.pos_stock_balance
      WHERE "productId"=4 AND "stockLocationId"=20`))[0].quantity).toBe(5);
    expect((await ds.query(`SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='order' AND "referenceId"=9 AND reason='order_cancelled'`))[0].n).toBe(1);
    expect((await ds.query('SELECT status,"reversalMovementId" FROM public.pos_stock_allocation WHERE "orderId"=9'))[0])
      .toMatchObject({ status: 'reversed', reversalMovementId: 2 });
  });

  it('rolls back every reversal write when the original location balance is missing', async () => {
    await ds.query('DELETE FROM public.pos_stock_balance WHERE "productId"=4 AND "stockLocationId"=20');

    await expect(ds.transaction(manager =>
      service.reverseOrderStockAllocation(manager, 9, 1)))
      .rejects.toThrow('Original stock balance is missing');

    expect((await ds.query('SELECT stock FROM public.product WHERE id=4'))[0].stock).toBe(8);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(1);
    expect((await ds.query('SELECT status,"reversalMovementId","reversedAt" FROM public.pos_stock_allocation WHERE "orderId"=9'))[0])
      .toMatchObject({ status: 'active', reversalMovementId: null, reversedAt: null });
  });

  it('rejects a deduction movement whose location differs from the allocation', async () => {
    await ds.query('INSERT INTO public.pos_stock_location (id) VALUES (21)');
    await ds.query('UPDATE public.inventory_movement SET "stockLocationId"=21 WHERE id=1');
    await expect(ds.transaction(manager =>
      service.reverseOrderStockAllocation(manager, 9, 1)))
      .rejects.toThrow('Original stock location does not match allocation');
    expect((await ds.query('SELECT stock FROM public.product WHERE id=4'))[0].stock).toBe(8);
    expect((await ds.query('SELECT status FROM public.pos_stock_allocation WHERE "orderId"=9'))[0].status).toBe('active');
  });
  it('cancels the order and reverses its stock in one transaction', async () => {
    const result = await service.cancel(9, { id: 1 } as any);
    expect(result).toEqual({ message: 'Order cancelled successfully' });
    expect((await ds.query('SELECT status FROM public."order" WHERE id=9'))[0].status).toBe('cancelled');
    expect((await ds.query('SELECT stock FROM public.product WHERE id=4'))[0].stock).toBe(10);
    expect((await ds.query(`SELECT quantity FROM public.pos_stock_balance
      WHERE "productId"=4 AND "stockLocationId"=20`))[0].quantity).toBe(5);
    expect((await ds.query(`SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='order' AND "referenceId"=9 AND reason='order_cancelled'`))[0].n).toBe(1);
  });

  it('keeps the order pending when stock reversal fails', async () => {
    await ds.query('DELETE FROM public.pos_stock_balance WHERE "productId"=4 AND "stockLocationId"=20');
    await expect(service.cancel(9, { id: 1 } as any)).rejects.toThrow('Original stock balance is missing');
    expect((await ds.query('SELECT status FROM public."order" WHERE id=9'))[0].status).toBe('pending_payment');
    expect((await ds.query('SELECT stock FROM public.product WHERE id=4'))[0].stock).toBe(8);
    expect((await ds.query('SELECT status FROM public.pos_stock_allocation WHERE "orderId"=9'))[0].status).toBe('active');
  });

  it('allows only one of two concurrent cancellation attempts to commit', async () => {
    const results = await Promise.allSettled([
      service.cancel(9, { id: 1 } as any),
      service.cancel(9, { id: 1 } as any),
    ]);
    expect(results.filter((r: any) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r: any) => r.status === 'rejected')).toHaveLength(1);
    expect((await ds.query('SELECT status FROM public."order" WHERE id=9'))[0].status).toBe('cancelled');
    expect((await ds.query(`SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='order' AND "referenceId"=9 AND reason='order_cancelled'`))[0].n).toBe(1);
  });

});
