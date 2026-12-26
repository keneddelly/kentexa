import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { AddPosLocationBootstrap1800006500000 } from '../database/migrations/1800006500000-AddPosLocationBootstrap';
import { ConfigurePosOnlineFulfilmentLocation1800009000000 } from '../database/migrations/1800009000000-ConfigurePosOnlineFulfilmentLocation';
import { AddSaleItemStockAllocation1800014000000 } from '../database/migrations/1800014000000-AddSaleItemStockAllocation';
import { SalesService } from './sales.service';
import { Sale, SaleStatus } from './entities/sale.entity';
import { SaleItem } from './entities/sale-item.entity';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS Gate E sale void restores location allocation: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  let service: SalesService;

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
      "isAvailable" boolean NOT NULL DEFAULT true, "updatedAt" timestamptz NOT NULL DEFAULT now()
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
    await ds.query(`CREATE TABLE public.sale (
      id serial PRIMARY KEY, "sellerId" integer NOT NULL REFERENCES public."user"(id),
      status varchar(24) NOT NULL, "voidedReason" text NULL
    )`);
    await ds.query(`CREATE TABLE public.sale_item (
      id serial PRIMARY KEY, "saleId" integer NOT NULL REFERENCES public.sale(id),
      "productId" integer NOT NULL REFERENCES public.product(id),
      quantity integer NOT NULL, "lineTotal" numeric(12,2) NOT NULL
    )`);
    const runner = ds.createQueryRunner();
    try {
      await new AddPosLocationBootstrap1800006500000().up(runner);
      await new ConfigurePosOnlineFulfilmentLocation1800009000000().up(runner);
      await new AddSaleItemStockAllocation1800014000000().up(runner);
    } finally { await runner.release(); }

    const dataSourceProxy: any = {
      transaction: (work: any) => ds.transaction((manager) => work({
        query: manager.query.bind(manager),
        getRepository: (entity: any) => {
          if (entity === Sale) {
            return {
              findOne: async ({ where }: any) => {
                const [row] = await manager.query('SELECT id,"sellerId",status,"voidedReason" FROM public.sale WHERE id=$1 AND "sellerId"=$2',
                  [where.id, where.sellerId]);
                if (!row) return null;
                const items = await manager.query(`SELECT id,"productId",quantity,"stockMode","stockLocationId",
                  "deductionMovementId","reversalMovementId","stockReversedAt","stockDeductedQuantity"
                  FROM public.sale_item WHERE "saleId"=$1 ORDER BY id`, [where.id]);
                return { ...row, items };
              },
              save: async (sale: any) => {
                await manager.query('UPDATE public.sale SET status=$2,"voidedReason"=$3 WHERE id=$1',
                  [sale.id, sale.status, sale.voidedReason]);
                return sale;
              },
            };
          }
          if (entity === SaleItem) {
            return {
              update: async ({ id }: any, patch: any) => manager.query(
                'UPDATE public.sale_item SET "reversalMovementId"=$2,"stockReversedAt"=$3 WHERE id=$1',
                [id, patch.reversalMovementId, patch.stockReversedAt],
              ),
            };
          }
          return {};
        },
      })),
    };
    service = new SalesService(
      {} as any, {} as any, {} as any, {} as any, {} as any,
      dataSourceProxy, {} as any, {} as any, {} as any, {} as any,
    );
  });

  beforeEach(async () => {
    await ds.query(`TRUNCATE TABLE public.sale_item, public.sale, public.pos_product_online_fulfilment_event,
      public.pos_stock_reconciliation_event, public.pos_product_stock_configuration,
      public.inventory_movement, public.pos_stock_balance, public.pos_stock_location,
      public.pos_outlet, public.product, public.operational_workspace, public."user"
      RESTART IDENTITY CASCADE`);
    await ds.query('INSERT INTO public."user" (id) VALUES (1),(2)');
    await ds.query('INSERT INTO public.operational_workspace (id) VALUES (10)');
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  async function fixture() {
    const [product] = await ds.query(`INSERT INTO public.product ("sellerId","workspaceId",name,stock)
      VALUES (1,10,'Sale item',7) RETURNING id`);
    const [outlet] = await ds.query(`INSERT INTO public.pos_outlet ("workspaceId",status)
      VALUES (10,'active') RETURNING id`);
    const [location] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    const [other] = await ds.query(`INSERT INTO public.pos_stock_location ("outletId",status)
      VALUES ($1,'active') RETURNING id`, [outlet.id]);
    await ds.query(`INSERT INTO public.pos_stock_balance ("productId","stockLocationId",quantity)
      VALUES ($1,$2,3),($1,$3,4)`, [product.id, location.id, other.id]);
    const [sale] = await ds.query(`INSERT INTO public.sale ("sellerId",status)
      VALUES (1,'completed') RETURNING id`);
    const [movement] = await ds.query(`INSERT INTO public.inventory_movement
      ("productId",delta,reason,"referenceType","referenceId","stockLocationId",
       "locationBalanceAfter","balanceAfter","createdByUserId")
      VALUES ($1,-2,'local_pos','sale',$2,$3,3,7,2) RETURNING id`, [product.id, sale.id, location.id]);
    const [item] = await ds.query(`INSERT INTO public.sale_item
      ("saleId","productId",quantity,"lineTotal","stockMode","stockLocationId","deductionMovementId")
      VALUES ($1,$2,2,100,'location_managed',$3,$4) RETURNING id`,
      [sale.id, product.id, location.id, movement.id]);
    return { productId: Number(product.id), saleId: Number(sale.id), saleItemId: Number(item.id), locationId: Number(location.id) };
  }

  it('does not add stock back when an offline legacy sale deducted zero units', async () => {
    const [product] = await ds.query(`INSERT INTO public.product ("sellerId","workspaceId",name,stock)
      VALUES (1,10,'Offline over-sale',7) RETURNING id`);
    const [sale] = await ds.query(`INSERT INTO public.sale ("sellerId",status)
      VALUES (1,'completed') RETURNING id`);
    await ds.query(`INSERT INTO public.sale_item
      ("saleId","productId",quantity,"lineTotal","stockMode","stockDeductedQuantity")
      VALUES ($1,$2,4,100,'legacy_shared',0)`, [sale.id, product.id]);
    await service.voidSale(1, Number(sale.id), 'Offline sale correction', 2);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [product.id]))[0].stock).toBe(7);
    expect((await ds.query('SELECT status FROM public.sale WHERE id=$1', [sale.id]))[0].status).toBe('voided');
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement'))[0].n).toBe(0);
  });

  it('restores only the recorded deducted quantity to the original location once', async () => {
    const { productId, saleId, locationId, saleItemId } = await fixture();
    const results = await Promise.allSettled([
      service.voidSale(1, saleId, 'Customer refund', 2),
      service.voidSale(1, saleId, 'Customer refund', 2),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(9);
    expect((await ds.query('SELECT quantity FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2',
      [productId, locationId]))[0].quantity).toBe(5);
    const [item] = await ds.query('SELECT "reversalMovementId","stockReversedAt" FROM public.sale_item WHERE id=$1', [saleItemId]);
    expect(item.reversalMovementId).toBeTruthy();
    expect(item.stockReversedAt).toBeTruthy();
    expect((await ds.query(`SELECT count(*)::int AS n FROM public.inventory_movement
      WHERE "referenceType"='sale' AND "referenceId"=$1 AND delta=2`, [saleId]))[0].n).toBe(1);
  });

  it('rolls back sale void when the original location balance is missing', async () => {
    const { productId, saleId, locationId } = await fixture();
    await ds.query('DELETE FROM public.pos_stock_balance WHERE "productId"=$1 AND "stockLocationId"=$2', [productId, locationId]);
    await expect(service.voidSale(1, saleId, 'Customer refund', 2)).rejects.toThrow();
    expect((await ds.query('SELECT status FROM public.sale WHERE id=$1', [saleId]))[0].status).toBe('completed');
    expect((await ds.query('SELECT stock FROM public.product WHERE id=$1', [productId]))[0].stock).toBe(7);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement WHERE delta=2'))[0].n).toBe(0);
  });

  it('rejects a deduction movement that points at a different location', async () => {
    const { productId, saleId, locationId } = await fixture();
    const [other] = await ds.query(`SELECT id FROM public.pos_stock_location WHERE id<>$1 ORDER BY id LIMIT 1`, [locationId]);
    await ds.query('UPDATE public.inventory_movement SET "stockLocationId"=$2 WHERE "referenceType"=\'sale\' AND "referenceId"=$1', [saleId, other.id]);
    await expect(service.voidSale(1, saleId, 'Customer refund', 2)).rejects.toThrow();
    expect((await ds.query('SELECT status FROM public.sale WHERE id=$1', [saleId]))[0].status).toBe('completed');
    expect((await ds.query('SELECT count(*)::int AS n FROM public.inventory_movement WHERE delta=2'))[0].n).toBe(0);
  });
});
