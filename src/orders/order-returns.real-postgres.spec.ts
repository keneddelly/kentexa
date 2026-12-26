import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { AddOrderReturnLifecycle1800005000000 } from '../database/migrations/1800005000000-AddOrderReturnLifecycle';
import { AddOrderReturnTransportAssignments1800006000000 } from '../database/migrations/1800006000000-AddOrderReturnTransportAssignments';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { OrderReturnsService } from './order-returns.service';
import { OrderReturnDisposition } from './entities/order-return.entity';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS order return lifecycle: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  let service: OrderReturnsService;
  const migration = new AddOrderReturnLifecycle1800005000000();
  const reverseMigration = new AddOrderReturnTransportAssignments1800006000000();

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
    await ds.query(`CREATE TABLE public.product (
      id serial PRIMARY KEY, stock integer NOT NULL DEFAULT 0, "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await ds.query(`CREATE TABLE public."order" (
      id serial PRIMARY KEY, "buyerId" integer NOT NULL REFERENCES public."user"(id),
      "sellerId" integer NOT NULL REFERENCES public."user"(id),
      "productId" integer NOT NULL REFERENCES public.product(id),
      quantity integer NOT NULL, status varchar NOT NULL,
      "paymentStatus" varchar, "paymentMethod" varchar
    )`);
    await ds.query('CREATE TABLE public.parcel (id serial PRIMARY KEY, "orderId" integer REFERENCES public."order"(id))');
    await ds.query('CREATE TABLE public.pos_stock_location (id serial PRIMARY KEY)');
    await ds.query('CREATE TABLE public.super_agent (id serial PRIMARY KEY)');
    await ds.query('CREATE TABLE public.transport_assignment (id serial PRIMARY KEY)');
    await ds.query('CREATE TABLE public.transport_provider (id serial PRIMARY KEY, status varchar NOT NULL, "userId" integer NULL)');
    await ds.query(`CREATE TYPE public.inventory_movement_reason_enum AS ENUM
      ('purchase','local_pos','kentexa_online','manual','return','damaged','adjustment','order_cancelled')`);
    await ds.query(`CREATE TABLE public.inventory_movement (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      delta integer NOT NULL, reason public.inventory_movement_reason_enum NOT NULL, "referenceType" varchar NOT NULL,
      "referenceId" integer, "stockLocationId" integer, "locationBalanceAfter" integer,
      "balanceAfter" integer NOT NULL, note text, "createdByUserId" integer NOT NULL REFERENCES public."user"(id),
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_allocation (
      id serial PRIMARY KEY, "orderId" integer NOT NULL REFERENCES public."order"(id),
      "productId" integer NOT NULL REFERENCES public.product(id), "stockMode" varchar NOT NULL,
      "stockLocationId" integer REFERENCES public.pos_stock_location(id), quantity integer NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.pos_stock_balance (
      id serial PRIMARY KEY, "productId" integer NOT NULL REFERENCES public.product(id),
      "stockLocationId" integer NOT NULL REFERENCES public.pos_stock_location(id),
      quantity integer NOT NULL, "updatedAt" timestamptz NOT NULL DEFAULT now(),
      UNIQUE ("productId","stockLocationId")
    )`);

    const runner = ds.createQueryRunner();
    try { await migration.up(runner); await reverseMigration.up(runner); } finally { await runner.release(); }
    service = new OrderReturnsService(ds);
  });

  beforeEach(async () => {
    await ds.query(`TRUNCATE TABLE public.order_return_custody_event, public.order_return_item,
      public.order_return, public.inventory_movement, public.pos_stock_balance,
      public.pos_stock_allocation, public.order_return_transport_assignment, public.transport_provider,
      public.parcel, public."order", public.product,
      public.pos_stock_location, public."user" RESTART IDENTITY CASCADE`);
    await ds.query('INSERT INTO public."user" (id) VALUES (1),(2),(3)');
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  async function makeLocationOrder(quantity = 2) {
    const [product] = await ds.query('INSERT INTO public.product (stock) VALUES (8) RETURNING id');
    const [location] = await ds.query('INSERT INTO public.pos_stock_location DEFAULT VALUES RETURNING id');
    const [order] = await ds.query(`INSERT INTO public."order"
      ("buyerId","sellerId","productId",quantity,status,"paymentStatus","paymentMethod")
      VALUES (1,2,$1,$2,'delivered','paid','online') RETURNING id`, [product.id, quantity]);
    await ds.query(`INSERT INTO public.pos_stock_allocation
      ("orderId","productId","stockMode","stockLocationId",quantity)
      VALUES ($1,$2,'location_managed',$3,$4)`, [order.id, product.id, location.id, quantity]);
    await ds.query(`INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
      VALUES ($1,$2,3)`, [product.id, location.id]);
    return { orderId: order.id, productId: product.id, locationId: location.id };
  }

  it('serializes same-key retries and preserves the original return identity', async () => {
    const { orderId } = await makeLocationOrder();
    const key = '123e4567-e89b-42d3-a456-426614174000';
    const results = await Promise.all([
      service.requestReturn(orderId, 1, key, 'Item arrived damaged', 1),
      service.requestReturn(orderId, 1, key, 'Item arrived damaged', 1),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.order_return'))[0].n).toBe(1);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.order_return_item'))[0].n).toBe(1);
    await expect(service.requestReturn(orderId, 1, key, 'Different reason', 1)).rejects.toThrow();
  });

  it('posts exactly one return movement under concurrent duplicate restock inspection', async () => {
    const { orderId, productId, locationId } = await makeLocationOrder();
    const [ret] = await ds.query(`INSERT INTO public.order_return
      ("orderId","buyerId","sellerId","requestKey",reason,status)
      VALUES ($1,1,2,'123e4567-e89b-42d3-a456-426614174001','Customer return','received') RETURNING id`, [orderId]);
    await ds.query(`INSERT INTO public.order_return_item
      ("returnId","productId",quantity,"originalStockLocationId")
      VALUES ($1,$2,1,$3)`, [ret.id, productId, locationId]);

    const results = await Promise.all([
      service.inspectReturn(ret.id, 2, 2, OrderReturnDisposition.RESTOCK, 'Seal intact'),
      service.inspectReturn(ret.id, 2, 2, OrderReturnDisposition.RESTOCK, 'Seal intact'),
    ]);
    expect(results.every(Boolean)).toBe(true);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(9);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2',
      [productId, locationId]))[0].quantity).toBe(4);
    const [movementCount] = await ds.query(`SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='order_return' AND "referenceId"=$1`, [ret.id]);
    expect(movementCount.n).toBe(1);
    const [item] = await ds.query('SELECT disposition,"inventoryMovementId" FROM public.order_return_item WHERE "returnId"=$1', [ret.id]);
    expect(item.disposition).toBe('restock');
    expect(item.inventoryMovementId).toBeTruthy();
  });

  it('quarantines damaged goods without increasing sellable stock', async () => {
    const { orderId, productId, locationId } = await makeLocationOrder();
    const [ret] = await ds.query(`INSERT INTO public.order_return
      ("orderId","buyerId","sellerId","requestKey",reason,status)
      VALUES ($1,1,2,'123e4567-e89b-42d3-a456-426614174002','Damaged goods','received') RETURNING id`, [orderId]);
    await ds.query(`INSERT INTO public.order_return_item
      ("returnId","productId",quantity,"originalStockLocationId")
      VALUES ($1,$2,1,$3)`, [ret.id, productId, locationId]);
    await service.inspectReturn(ret.id, 2, 2, OrderReturnDisposition.QUARANTINE, 'Broken casing');
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(8);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2',
      [productId, locationId]))[0].quantity).toBe(3);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });


  it('runs reverse carrier custody from offer through seller receipt in PostgreSQL', async () => {
    const { orderId } = await makeLocationOrder();
    const requested = await service.requestReturn(orderId, 1,
      '123e4567-e89b-42d3-a456-426614174010', 'Item arrived damaged', 1);
    await service.reviewReturn(requested.id, 3, { roleType: AccountRoleType.ADMIN } as any, true);
    const [provider] = await ds.query(
      'INSERT INTO public.transport_provider (status,"userId") VALUES (\'verified\',3) RETURNING id',
    );
    const assigned = await service.assignReverseCarrier(
      requested.id, provider.id, 3, { roleType: AccountRoleType.ADMIN } as any);
    const assignmentId = assigned.reverseAssignments?.[0]?.id;
    expect(assignmentId).toBeTruthy();
    const providerRole = { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: provider.id } as any;
    await service.respondReverseCarrierAssignment(assignmentId, 3, providerRole, true);
    await service.collectReverseReturn(assignmentId, 3, providerRole,
      'https://res.cloudinary.com/kentexa/image/upload/returns/collection-10.jpg');
    await service.deliverReverseReturn(assignmentId, 3, providerRole,
      'https://res.cloudinary.com/kentexa/image/upload/returns/delivery-10.jpg');
    await service.confirmSellerReceipt(requested.id, 2, 2,
      'https://res.cloudinary.com/kentexa/image/upload/returns/seller-receipt-10.jpg');

    const [ret] = await ds.query('SELECT status FROM public.order_return WHERE id=$1', [requested.id]);
    expect(ret.status).toBe('received');
    const [assignment] = await ds.query(
      'SELECT status FROM public.order_return_transport_assignment WHERE id=$1', [assignmentId]);
    expect(assignment.status).toBe('delivered');
    const events = await ds.query(
      'SELECT "eventKind","fromCustodianId","toCustodianId","returnTransportAssignmentId" FROM public.order_return_custody_event WHERE "returnId"=$1 ORDER BY "recordedAt"',
      [requested.id]);
    expect(events.map((e: any) => e.eventKind)).toEqual(expect.arrayContaining([
      'reverse_carrier_offered', 'reverse_carrier_accepted', 'reverse_carrier_collected',
      'reverse_carrier_delivered_to_seller', 'seller_physically_received',
    ]));
    const collected = events.find((e: any) => e.eventKind === 'reverse_carrier_collected');
    expect(Number(collected.fromCustodianId)).toBe(1);
    expect(Number(collected.toCustodianId)).toBe(Number(provider.id));
    expect(Number(collected.returnTransportAssignmentId)).toBe(Number(assignmentId));
  });

  it('allows cancellation and reassignment before collection', async () => {
    const { orderId } = await makeLocationOrder();
    const requested = await service.requestReturn(orderId, 1,
      '123e4567-e89b-42d3-a456-426614174011', 'Wrong item delivered', 1);
    await service.reviewReturn(requested.id, 3, { roleType: AccountRoleType.ADMIN } as any, true);
    const [provider1] = await ds.query(
      'INSERT INTO public.transport_provider (status) VALUES (\'verified\') RETURNING id');
    const [provider2] = await ds.query(
      'INSERT INTO public.transport_provider (status) VALUES (\'active\') RETURNING id');
    const first = await service.assignReverseCarrier(
      requested.id, provider1.id, 3, { roleType: AccountRoleType.ADMIN } as any);
    const firstId = first.reverseAssignments?.[0]?.id;
    await service.cancelReverseCarrierAssignment(firstId, 3,
      { roleType: AccountRoleType.ADMIN } as any, 'Carrier unavailable');
    const second = await service.assignReverseCarrier(
      requested.id, provider2.id, 3, { roleType: AccountRoleType.ADMIN } as any);
    expect(second.reverseAssignments?.length).toBe(2);
    expect(second.reverseAssignments?.[1]?.status).toBe('offered');
  });

  it('rejects a restock when the original location balance is missing and rolls back all writes', async () => {
    const { orderId, productId, locationId } = await makeLocationOrder();
    const [ret] = await ds.query(`INSERT INTO public.order_return
      ("orderId","buyerId","sellerId","requestKey",reason,status)
      VALUES ($1,1,2,'123e4567-e89b-42d3-a456-426614174003','Return','received') RETURNING id`, [orderId]);
    await ds.query(`INSERT INTO public.order_return_item
      ("returnId","productId",quantity,"originalStockLocationId")
      VALUES ($1,$2,1,$3)`, [ret.id, productId, locationId]);
    await ds.query('DELETE FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2', [productId, locationId]);
    await expect(service.inspectReturn(ret.id, 2, 2, OrderReturnDisposition.RESTOCK, 'Looks sellable')).rejects.toThrow();
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(8);
    expect((await ds.query('SELECT status FROM public.order_return WHERE id=$1', [ret.id]))[0].status).toBe('received');
    expect((await ds.query('SELECT disposition FROM public.order_return_item WHERE "returnId"=$1', [ret.id]))[0].disposition).toBe('pending');
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });
});
