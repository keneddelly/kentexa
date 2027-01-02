import 'reflect-metadata';
import { Client } from 'pg';
import { DataSource } from 'typeorm';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../../business/b5b-closure-test-db';
import { AddParcelCustodyEvent1788278400000 } from './1788278400000-AddParcelCustodyEvent';
import { AllowAuthenticatedTransporterCustodyActor1794500000000 } from './1794500000000-AllowAuthenticatedTransporterCustodyActor';

const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('Authenticated transporter custody actor migration: real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  beforeAll(async () => {
    const client = new Client(config!);
    await client.connect();
    try { await resetB5BTestSchema(client); } finally { await client.end(); }
    ds = new DataSource({ type: 'postgres', host: config!.host, port: config!.port,
      username: config!.user, password: config!.password, database: config!.database,
      synchronize: false, entities: [] });
    await ds.initialize();
    await ds.query(`CREATE TABLE public.parcel (id integer PRIMARY KEY)`);
    await ds.query(`INSERT INTO public.parcel (id) VALUES (1)`);
    const runner = ds.createQueryRunner();
    try { await new AddParcelCustodyEvent1788278400000().up(runner); }
    finally { await runner.release(); }
  });
  afterAll(async () => { if (ds) await ds.destroy(); });

  it('accepts authenticated provider custody while preserving existing actor rules', async () => {
    const runner = ds.createQueryRunner();
    try { await new AllowAuthenticatedTransporterCustodyActor1794500000000().up(runner); }
    finally { await runner.release(); }

    const row = (await ds.query(`
      INSERT INTO public.parcel_custody_event
        ("parcelId","eventKind","operationKey","fromCustodianType","fromCustodianId",
         "toCustodianType","toCustodianId","actorSource","actorUserId","actorProviderId","evidenceRef")
      VALUES (1,'transport_provider_collected','shehena-collected:1',
        'super_agent',22,'transport_provider',9,'transport_provider',7,9,'shehena:1')
      RETURNING "actorSource","actorUserId","actorProviderId"`))[0];
    expect(row).toEqual({ actorSource: 'transport_provider', actorUserId: 7, actorProviderId: 9 });
  });

  it('still rejects incomplete authenticated provider identity', async () => {
    await expect(ds.query(`
      INSERT INTO public.parcel_custody_event
        ("parcelId","eventKind","operationKey","actorSource","actorUserId")
      VALUES (1,'transport_provider_collected','bad-provider-actor','transport_provider',7)`))
      .rejects.toThrow();
  });

  it('refuses rollback after transporter custody evidence has been recorded', async () => {
    const migration = new AllowAuthenticatedTransporterCustodyActor1794500000000();
    const runner = ds.createQueryRunner();
    try {
      await expect(migration.down(runner))
        .rejects.toThrow('Cannot revert authenticated transporter custody actor constraint while evidence exists');
    } finally { await runner.release(); }
    const row = (await ds.query(`SELECT count(*)::int AS n FROM public.parcel_custody_event
      WHERE "actorSource" = 'transport_provider'`))[0];
    expect(row.n).toBe(1);
  });
});