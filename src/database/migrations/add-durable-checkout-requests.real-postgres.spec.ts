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
    await ds.query('CREATE TABLE public."user" (id integer PRIMARY KEY)');
    await ds.query('CREATE TABLE public."order" (id integer PRIMARY KEY)');
    await ds.query('INSERT INTO public."user" VALUES (1),(2)');
    await ds.query('INSERT INTO public."order" VALUES (101),(102)');
  });

  beforeEach(async () => {
    if (ds?.isInitialized) {
      // The test suite starts from an empty isolated schema; ensure the
      // idempotent migration has created the ledger before truncating it.
      await up();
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
    await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (2,'checkout-a',repeat('b',64))
    `);
    expect((await ds.query(`
      SELECT count(*)::int AS n FROM public.checkout_request
      WHERE "buyerId"=2 AND "checkoutKey"='checkout-a'
    `))[0].n).toBe(1);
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
      VALUES ($1,0,repeat('b',64),'processing',repeat('c',32)) RETURNING id
    `, [request.id])).resolves.toHaveLength(1);
    const released = await ds.query(`
      UPDATE public.checkout_request_line SET status='pending', "claimToken"=NULL WHERE "checkoutRequestId"=$1 RETURNING id
    `, [request.id]);
    expect(rowsOf(released)).toHaveLength(1);
  });

  it('serializes simultaneous submissions for the same buyer and key', async () => {
    await up();
    const insert = () => ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-race',repeat('a',64))
      ON CONFLICT ("buyerId","checkoutKey") DO NOTHING
      RETURNING id
    `);
    const results = await Promise.all([insert(), insert()]);
    expect(results.reduce((n, rows) => n + rows.length, 0)).toBe(1);
    expect((await ds.query(`
      SELECT count(*)::int AS n FROM public.checkout_request
      WHERE "buyerId"=1 AND "checkoutKey"='checkout-race'
    `))[0].n).toBe(1);
  });

  it('keeps the original payload identity when a key is retried with changed details', async () => {
    await up();
    await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-immutable',repeat('a',64))
    `);
    await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-immutable',repeat('b',64))
      ON CONFLICT ("buyerId","checkoutKey") DO NOTHING
    `);
    const [stored] = await ds.query(`
      SELECT "payloadHash" FROM public.checkout_request
      WHERE "buyerId"=1 AND "checkoutKey"='checkout-immutable'
    `);
    expect(stored.payloadHash).toBe('a'.repeat(64));
    expect(stored.payloadHash).not.toBe('b'.repeat(64));
  });

  it('keeps successful lines intact while failed lines are retried', async () => {
    await up();
    const [request] = await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-partial',repeat('a',64)) RETURNING id
    `);
    await ds.query(`
      INSERT INTO public.checkout_request_line
        ("checkoutRequestId","lineIndex","lineHash",status,"orderId")
      VALUES ($1,0,repeat('b',64),'created',101)
    `, [request.id]);
    await ds.query(`
      INSERT INTO public.checkout_request_line
        ("checkoutRequestId","lineIndex","lineHash",status,"errorCode")
      VALUES ($1,1,repeat('c',64),'failed','checkout_line_failed')
    `, [request.id]);
    const retryResult = await ds.query(`
      UPDATE public.checkout_request_line
      SET status='processing', "claimToken"=repeat('d',32), "errorCode"=NULL
      WHERE "checkoutRequestId"=$1 AND "lineIndex"=1 AND status='failed'
      RETURNING id
    `, [request.id]);
    expect(rowsOf(retryResult)[0]?.id).toBeTruthy();
    const lines = await ds.query(`
      SELECT "lineIndex",status,"orderId" FROM public.checkout_request_line
      WHERE "checkoutRequestId"=$1 ORDER BY "lineIndex"
    `, [request.id]);
    expect(lines).toEqual([
      expect.objectContaining({ lineIndex: 0, status: 'created', orderId: 101 }),
      expect.objectContaining({ lineIndex: 1, status: 'processing', orderId: null }),
    ]);
  });

  it('allows only one live worker to claim a line and fences a reclaimed worker', async () => {
    await up();
    const [request] = await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-fence',repeat('a',64)) RETURNING id
    `);
    const [line] = await ds.query(`
      INSERT INTO public.checkout_request_line ("checkoutRequestId","lineIndex","lineHash")
      VALUES ($1,0,repeat('b',64)) RETURNING id
    `, [request.id]);

    const claim = async (token: string) => ds.query(`
      UPDATE public.checkout_request_line
      SET status='processing', "claimToken"=$2, "updatedAt"=NOW()
      WHERE id=$1 AND status IN ('pending','failed')
      RETURNING id
    `, [line.id, token]);
    const claims = await Promise.all([claim('a'.repeat(32)), claim('b'.repeat(32))]);
    expect(claims.reduce((n, result) => n + rowsOf(result).length, 0)).toBe(1);

    await ds.query(`
      UPDATE public.checkout_request_line
      SET "updatedAt"=NOW() - INTERVAL '11 minutes'
      WHERE id=$1 AND status='processing'
    `, [line.id]);
    await ds.query(`
      UPDATE public.checkout_request_line
      SET status='pending', "claimToken"=NULL, "updatedAt"=NOW()
      WHERE id=$1 AND status='processing'
        AND "updatedAt" < NOW() - INTERVAL '10 minutes'
    `, [line.id]);
    const reclaimed = await claim('c'.repeat(32));
    expect(rowsOf(reclaimed)).toHaveLength(1);

    const staleCompletion = await ds.query(`
      UPDATE public.checkout_request_line
      SET status='created', "claimToken"=NULL, "orderId"=101
      WHERE id=$1 AND status='processing' AND "claimToken"=$2
      RETURNING id
    `, [line.id, 'a'.repeat(32)]);
    expect(rowsOf(staleCompletion)).toHaveLength(0);
    const currentCompletion = await ds.query(`
      UPDATE public.checkout_request_line
      SET status='created', "claimToken"=NULL, "orderId"=101
      WHERE id=$1 AND status='processing' AND "claimToken"=$2
      RETURNING id
    `, [line.id, 'c'.repeat(32)]);
    expect(rowsOf(currentCompletion)).toHaveLength(1);
  });

  it('allows only one concurrent buyer to consume the final stock unit', async () => {
    await ds.query('CREATE TABLE public.checkout_test_stock (id integer PRIMARY KEY, stock integer NOT NULL CHECK (stock >= 0))');
    await ds.query('INSERT INTO public.checkout_test_stock VALUES (1,1)');
    try {
      const consume = () => ds.transaction(async (manager) => {
        const rows = await manager.query(`
          UPDATE public.checkout_test_stock SET stock=stock-1
          WHERE id=1 AND stock >= 1 RETURNING stock
        `);
        return rowsOf(rows).length;
      });
      const outcomes = await Promise.all([consume(), consume()]);
      expect(outcomes.reduce((sum, n) => sum + n, 0)).toBe(1);
      expect((await ds.query('SELECT stock FROM public.checkout_test_stock WHERE id=1'))[0].stock).toBe(0);
    } finally {
      await ds.query('DROP TABLE IF EXISTS public.checkout_test_stock');
    }
  });

  it('rolls back stock and order creation on a crashed checkout, then safely retries the claimed line', async () => {
    await up();
    const [request] = await ds.query(`
      INSERT INTO public.checkout_request ("buyerId","checkoutKey","payloadHash")
      VALUES (1,'checkout-crash-retry',repeat('a',64)) RETURNING id
    `);
    const [line] = await ds.query(`
      INSERT INTO public.checkout_request_line
        ("checkoutRequestId","lineIndex","lineHash",status,"claimToken")
      VALUES ($1,0,repeat('b',64),'processing',repeat('c',32)) RETURNING id
    `, [request.id]);
    await ds.query('CREATE TABLE public.checkout_crash_stock (id integer PRIMARY KEY, stock integer NOT NULL CHECK (stock >= 0))');
    await ds.query('INSERT INTO public.checkout_crash_stock VALUES (1,1)');

    try {
      await expect(ds.transaction(async (manager) => {
        const [claimed] = rowsOf(await manager.query(`
          SELECT id FROM public.checkout_request_line
          WHERE id=$1 AND status='processing' AND "claimToken"=$2
          FOR UPDATE
        `, [line.id, 'c'.repeat(32)]));
        expect(claimed).toBeTruthy();
        const consumed = rowsOf(await manager.query(`
          UPDATE public.checkout_crash_stock SET stock=stock-1
          WHERE id=1 AND stock >= 1 RETURNING stock
        `));
        expect(consumed).toHaveLength(1);
        await manager.query('INSERT INTO public."order" (id) VALUES (103)');
        await manager.query(`
          UPDATE public.checkout_request_line
          SET status='created', "claimToken"=NULL, "orderId"=103
          WHERE id=$1 AND status='processing' AND "claimToken"=$2
        `, [line.id, 'c'.repeat(32)]);
        throw new Error('simulated process crash before commit');
      })).rejects.toThrow('simulated process crash before commit');

      expect((await ds.query('SELECT stock FROM public.checkout_crash_stock WHERE id=1'))[0].stock).toBe(1);
      expect((await ds.query('SELECT count(*)::int AS n FROM public."order" WHERE id=103'))[0].n).toBe(0);
      const [stillClaimed] = await ds.query(`
        SELECT status, "claimToken", "orderId" FROM public.checkout_request_line WHERE id=$1
      `, [line.id]);
      expect(stillClaimed).toMatchObject({
        status: 'processing', claimToken: 'c'.repeat(32), orderId: null,
      });

      // The same live claim can retry after the failed transaction; all three
      // writes commit together, so no duplicate order or second stock deduction.
      await ds.transaction(async (manager) => {
        const [claimed] = rowsOf(await manager.query(`
          SELECT id FROM public.checkout_request_line
          WHERE id=$1 AND status='processing' AND "claimToken"=$2
          FOR UPDATE
        `, [line.id, 'c'.repeat(32)]));
        expect(claimed).toBeTruthy();
        const consumed = rowsOf(await manager.query(`
          UPDATE public.checkout_crash_stock SET stock=stock-1
          WHERE id=1 AND stock >= 1 RETURNING stock
        `));
        expect(consumed).toHaveLength(1);
        await manager.query('INSERT INTO public."order" (id) VALUES (103)');
        const completed = rowsOf(await manager.query(`
          UPDATE public.checkout_request_line
          SET status='created', "claimToken"=NULL, "orderId"=103
          WHERE id=$1 AND status='processing' AND "claimToken"=$2
          RETURNING id
        `, [line.id, 'c'.repeat(32)]));
        expect(completed).toHaveLength(1);
      });

      expect((await ds.query('SELECT stock FROM public.checkout_crash_stock WHERE id=1'))[0].stock).toBe(0);
      expect((await ds.query('SELECT count(*)::int AS n FROM public."order" WHERE id=103'))[0].n).toBe(1);
      const [completed] = await ds.query(`
        SELECT status, "claimToken", "orderId" FROM public.checkout_request_line WHERE id=$1
      `, [line.id]);
      expect(completed).toMatchObject({ status: 'created', claimToken: null, orderId: 103 });
    } finally {
      await ds.query('DROP TABLE IF EXISTS public.checkout_crash_stock');
      await ds.query('DELETE FROM public.checkout_request_line WHERE id=$1', [line.id]);
      await ds.query('DELETE FROM public.checkout_request WHERE id=$1', [request.id]);
      await ds.query('DELETE FROM public."order" WHERE id=103');
    }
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
