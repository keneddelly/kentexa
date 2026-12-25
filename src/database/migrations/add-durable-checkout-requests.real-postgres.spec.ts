import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../../business/b5b-closure-test-db';
import { AddDurableCheckoutRequests1800004000000 } from './1800004000000-AddDurableCheckoutRequests';

// Dedicated allow-listed local PostgreSQL test database only. Never points at Render.
const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('Durable checkout request migration: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  const migration = new AddDurableCheckoutRequests1800004000000();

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
    await ds.query('CREATE TABLE public."user" (id integer PRIMARY KEY)');
    await ds.query('CREATE TABLE public."order" (id integer PRIMARY KEY)');
    await ds.query('INSERT INTO public."user" VALUES (1),(2)');
    await ds.query('INSERT INTO public."order" VALUES (101),(102)');
  });

  beforeEach(async () => {
    if (ds?.isInitialized) {
      await ds.query('TRUNCATE TABLE public.checkout_request_line, public.checkout_request RESTART IDENTITY CASCADE');
    }
  });

  afterAll(async () => { if (ds) await ds.destroy(); });

  it('creates the request and line ledgers idempotently without backfilling', async () => {
    await up();
    await up();
    expect((await ds.query('SELECT count(*)::int AS n FROM public.checkout_request'))[0].n).toBe(0);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.checkout_request_line'))[0].n).toBe(0);
    const indexes = await ds.query(`
      SELECT indexname FROM pg_indexes
      WHERE schemaname='public' AND tablename IN ('checkout_request','checkout_request_line')
    `);
    expect(indexes.map((x: any) => x.indexname)).toEqual(expect.arrayContaining([
      'UQ_checkout_request_buyer_key',
      'UQ_checkout_request_line_index',
    ]));
  });

  it('enforces buyer-scoped checkout keys and immutable request identity uniqueness', async () => {
    await up();
    const request = await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-a',repeat('a',64)) RETURNING id
    `);
    await expect(ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-a',repeat('b',64))
    `)).rejects.toThrow();
    // Another buyer may legitimately use the same client key.
    await expect(ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (2,'checkout-a',repeat('b',64))
    `)).resolves.toHaveLength(1);
    expect(request[0].id).toBeTruthy();
  });

  it('records pending, created and failed line outcomes with unique line indexes', async () => {
    await up();
    const [request] = await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-b',repeat('c',64)) RETURNING id
    `);
    await ds.query(`
      INSERT INTO public.checkout_request_line ("checkoutRequestId","lineIndex","lineHash")
      VALUES ($1,0,repeat('d',64))
    `, [request.id]);
    await ds.query(`
      INSERT INTO public.checkout_request_line
        ("checkoutRequestId","lineIndex","lineHash",status,"orderId")
      VALUES ($1,1,repeat('e',64),'created',101)
    `, [request.id]);
    await ds.query(`
      INSERT INTO public.checkout_request_line
        ("checkoutRequestId","lineIndex","lineHash",status,"errorCode")
      VALUES ($1,2,repeat('f',64),'failed','OUT_OF_STOCK')
    `, [request.id]);
    expect((await ds.query('SELECT count(*)::int AS n FROM public.checkout_request_line'))[0].n).toBe(3);

    await expect(ds.query(`
      INSERT INTO public.checkout_request_line ("checkoutRequestId","lineIndex","lineHash")
      VALUES ($1,1,repeat('a',64))
    `, [request.id])).rejects.toThrow();
    await expect(ds.query(`
      INSERT INTO public.checkout_request_line
        ("checkoutRequestId","lineIndex","lineHash",status)
      VALUES ($1,3,repeat('a',64),'created')
    `, [request.id])).rejects.toThrow();
  });

  it('requires claim ownership only while a line is processing', async () => {
    await up();
    const [request] = await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-claim',repeat('a',64)) RETURNING id
    `);
    await expect(ds.query(`
      INSERT INTO public.checkout_request_line ("checkoutRequestId","lineIndex","lineHash",status)
      VALUES ($1,0,repeat('b',64),'processing')
    `, [request.id])).rejects.toThrow();
    await expect(ds.query(`
      INSERT INTO public.checkout_request_line ("checkoutRequestId","lineIndex","lineHash",status,"claimToken")
      VALUES ($1,0,repeat('b',64),'processing',repeat('c',32))
    `, [request.id])).resolves.toHaveLength(1);
    await expect(ds.query(`
      UPDATE public.checkout_request_line SET status='pending', "claimToken"=NULL WHERE "checkoutRequestId"=$1 RETURNING id
    `, [request.id])).resolves.toHaveLength(1);
  });

  it('protects referenced buyers and orders, validates hashes, and blocks destructive rollback', async () => {
    await up();
    const [request] = await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-c',repeat('a',64)) RETURNING id
    `);
    await ds.query(`
      INSERT INTO public.checkout_request_line
        ("checkoutRequestId","lineIndex","lineHash",status,"orderId")
      VALUES ($1,0,repeat('b',64),'created',101)
    `, [request.id]);
    await expect(ds.query('DELETE FROM public."user" WHERE id=1')).rejects.toThrow();
    await expect(ds.query('DELETE FROM public."order" WHERE id=101')).rejects.toThrow();
    await expect(ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (2,'bad-hash','not-a-sha256')
    `)).rejects.toThrow();
    await expect(migration.down()).rejects.toThrow('intentionally non-reversible');
    expect((await ds.query(`SELECT to_regclass('public.checkout_request') AS t`))[0].t)
      .toBe('checkout_request');
  });
});
