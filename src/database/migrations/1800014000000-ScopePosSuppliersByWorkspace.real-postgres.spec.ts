import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../../business/b5b-closure-test-db';
import { ScopePosSuppliersByWorkspace1800014000000 } from './1800014000000-ScopePosSuppliersByWorkspace';

// Dedicated allow-listed local PostgreSQL test database only. Never points at Render.
const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('POS supplier workspace uniqueness migration: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  const migration = new ScopePosSuppliersByWorkspace1800014000000();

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
    await ds.query(`
      CREATE TABLE public.pos_supplier (
        id serial PRIMARY KEY,
        "sellerId" integer NOT NULL,
        "workspaceId" integer NULL,
        name varchar(120) NOT NULL,
        phone varchar(30) NULL
      )
    `);
    // Reproduce the deployed seller-wide unique index before applying migration.
    await ds.query(`
      CREATE UNIQUE INDEX "UQ_pos_supplier_name"
      ON public.pos_supplier ("sellerId", lower(name))
    `);
    await ds.query(`
      INSERT INTO public.pos_supplier ("sellerId","workspaceId",name)
      VALUES (7,42,'Same Supplier'), (8,NULL,'Legacy Supplier')
    `);
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  it('keeps existing rows and permits same supplier name in separate workspaces', async () => {
    await up();
    await up();

    const workspaceInsert = (workspaceId: number) => ds.query(`
      INSERT INTO public.pos_supplier ("sellerId","workspaceId",name,phone)
      VALUES (7,$1,'Same Supplier',NULL)
      ON CONFLICT ("sellerId","workspaceId",lower(name))
        WHERE ("workspaceId" IS NOT NULL)
      DO UPDATE SET phone=COALESCE(EXCLUDED.phone, public.pos_supplier.phone)
      RETURNING id
    `, [workspaceId]);

    const workspace42 = await workspaceInsert(42);
    const workspace43 = await workspaceInsert(43);
    const workspace42Again = await workspaceInsert(42);
    expect(workspace42).toHaveLength(1);
    expect(workspace43).toHaveLength(1);
    expect(Number(workspace42Again[0].id)).toBe(Number(workspace42[0].id));
    expect(Number(workspace43[0].id)).not.toBe(Number(workspace42[0].id));

    const count = await ds.query(`
      SELECT count(*)::int AS n FROM public.pos_supplier
      WHERE "sellerId"=7 AND lower(name)=lower('Same Supplier')
    `);
    expect(count[0].n).toBe(2);
  });

  it('keeps legacy null-workspace suppliers in their own conflict namespace', async () => {
    await up();
    const first = await ds.query(`
      INSERT INTO public.pos_supplier ("sellerId","workspaceId",name)
      VALUES (8,NULL,'Legacy Supplier')
      ON CONFLICT ("sellerId",lower(name)) WHERE ("workspaceId" IS NULL)
      DO UPDATE SET phone=COALESCE(EXCLUDED.phone,public.pos_supplier.phone)
      RETURNING id
    `);
    const second = await ds.query(`
      INSERT INTO public.pos_supplier ("sellerId","workspaceId",name)
      VALUES (8,NULL,'Legacy Supplier')
      ON CONFLICT ("sellerId",lower(name)) WHERE ("workspaceId" IS NULL)
      DO UPDATE SET phone=COALESCE(EXCLUDED.phone,public.pos_supplier.phone)
      RETURNING id
    `);
    expect(Number(second[0].id)).toBe(Number(first[0].id));
  });
});
