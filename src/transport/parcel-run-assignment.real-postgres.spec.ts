import 'reflect-metadata';
import { MakeShipmentProviderTenderGenerationSafe1788289200000 } from '../database/migrations/1788289200000-MakeShipmentProviderTenderGenerationSafe';
import { Client } from 'pg';
import { DataSource, Repository } from 'typeorm';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { getB5BTestConnectionConfig, resetB5BTestSchema, B5B_BASE_ENTITIES } from '../business/b5b-closure-test-db';
import { TransportService } from './transport.service';
import { TransportRunService } from './transport-run.service';
import { ParcelRunAssignmentService } from './parcel-run-assignment.service';
import { RouteStop } from './entities/route-stop.entity';
import { TransportRun } from './entities/transport-run.entity';
import { TransportRunStop } from './entities/transport-run-stop.entity';
import { Vehicle } from './entities/vehicle.entity';
import { ParcelRunAssignment, ParcelRunAssignmentStatus } from './entities/parcel-run-assignment.entity';
import { TransportProvider, ProviderStatus, ProviderType } from './entities/transport-provider.entity';
import { TransportRoute, RouteType } from './entities/transport-route.entity';
import { User } from '../users/entities/user.entity';
import { ensureRouteStopDeferrableSequenceConstraint } from './route-stop-schema';
import { ParcelCustodyEvent } from '../super-agents/entities/parcel-custody-event.entity';
import { SuperAgent, SuperAgentStatus } from '../super-agents/entities/super-agent.entity';
import { AccountRoleType, RoleProfileType } from '../role-context/entities/account-role.entity';
import { RoleContext } from '../role-context/role-context.types';
import { SuperAgentHandlingRate } from '../super-agent-commission/entities/super-agent-handling-rate.entity';
import { SuperAgentHandlingEarning } from '../super-agent-commission/entities/super-agent-handling-earning.entity';
import { SuperAgentHandlingEarningObligation, EarningObligationStatus } from '../super-agent-commission/entities/super-agent-handling-earning-obligation.entity';
import { SuperAgentCashCollection } from '../super-agent-commission/entities/super-agent-cash-collection.entity';
import { SuperAgentHandlingRateService } from '../super-agent-commission/super-agent-handling-rate.service';
import { SuperAgentHandlingEarningService } from '../super-agent-commission/super-agent-handling-earning.service';
import { SuperAgentHandlingEarningObligationService } from '../super-agent-commission/super-agent-handling-earning-obligation.service';
import {
  ensureSuperAgentHandlingRateNoOverlapConstraint,
  ensureSuperAgentEconomicLedgersImmutable,
} from '../super-agent-commission/super-agent-commission-schema';
import { ActivityEventService } from '../activity/activity-event.service';
import { ActivityEvent, ActivityCategory } from '../activity/entities/activity-event.entity';

/**
 * Stage 3S-C3 — ParcelRunAssignment + multi-stop parcel movement, proved
 * against REAL PostgreSQL. The central invariant: a Run starting at
 * Kariakoo can carry a Mbagala->Bunju parcel leg without implying the
 * parcel started at Kariakoo -- proven directly, not by omission.
 */
const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('Stage 3S-C3 — parcel run assignment and multi-stop movement, real PostgreSQL', () => {
  jest.setTimeout(120000);
  let ds: DataSource;
  let providers: Repository<TransportProvider>;
  let routes: Repository<TransportRoute>;
  let routeStops: Repository<RouteStop>;
  let runs: Repository<TransportRun>;
  let runStops: Repository<TransportRunStop>;
  let transport: TransportService;
  let runService: TransportRunService;
  let assignmentService: ParcelRunAssignmentService;
  let rateService: SuperAgentHandlingRateService;
  let earningService: SuperAgentHandlingEarningService;
  let earningRepo: Repository<SuperAgentHandlingEarning>;
  let obligationService: SuperAgentHandlingEarningObligationService;
  let obligationRepo: Repository<SuperAgentHandlingEarningObligation>;
  let activityEventService: ActivityEventService;
  let activityEventRepo: Repository<ActivityEvent>;
  let userSeq = 0;
  let parcelSeq = 0;

  const mkProviderWithUser = async (status: ProviderStatus = ProviderStatus.VERIFIED) => {
    const u = await ds.getRepository(User).save(ds.getRepository(User).create({
      email: `c3-${++userSeq}@s3sc3.local`, phone: `+2555${String(userSeq).padStart(8, '0')}`, password: 'x', name: 'P',
    } as any));
    const p = await providers.save(providers.create({ name: 'P', type: ProviderType.VAN, status, userId: (u as any).id } as any) as unknown as TransportProvider);
    return { userId: (u as any).id as number, provider: p };
  };
  const mkRoute = (providerId: number, o: Partial<TransportRoute> = {}) =>
    routes.save(routes.create({
      providerId, routeType: RouteType.LOCAL_LOOP, originCity: 'Dar es Salaam', destinationCity: 'Dar es Salaam',
      pricePerKg: 100, fixedFee: 500, isActive: true, ...o,
    } as any) as unknown as TransportRoute);
  // A real SuperAgent -- already safely registerable in this same
  // synchronize:true DataSource (B5B_BASE_ENTITIES already includes it
  // elsewhere in this lineage), unlike Parcel.
  const mkSuperAgent = async () => {
    const u = await ds.getRepository(User).save(ds.getRepository(User).create({
      email: `c4-sa-${++userSeq}@s3sc4.local`, phone: `+2556${String(userSeq).padStart(8, '0')}`, password: 'x', name: 'SA',
    } as any));
    return ds.getRepository(SuperAgent).save(ds.getRepository(SuperAgent).create({
      userId: (u as any).id, businessName: 'Hub', city: 'Dar es Salaam', status: SuperAgentStatus.ACTIVE,
    } as any) as unknown as SuperAgent);
  };
  const mkRoleContext = (userId: number, profileId: number): RoleContext => ({
    userId, accountRoleId: userId, roleType: AccountRoleType.TRANSPORT_PROVIDER,
    profileType: RoleProfileType.TRANSPORT_PROVIDER, profileId,
    capabilities: [], sessionId: `s-${userId}`, contextVersion: 1,
  });
  // Stage 3S-C6: a DIFFERENT actor shape for the RECEIVING Super Agent's own
  // confirmReceipt() calls -- distinct from the provider's own mkRoleContext,
  // since confirmReceipt's whole point is that this is a genuinely separate,
  // independently authenticated actor.
  const mkSuperAgentRoleContext = (userId: number, profileId: number): RoleContext => ({
    userId, accountRoleId: userId, roleType: AccountRoleType.SUPER_AGENT,
    profileType: RoleProfileType.SUPER_AGENT, profileId,
    capabilities: [], sessionId: `sa-${userId}`, contextVersion: 1,
  });
  // Parcel is a bare stub table here -- the service only ever needs to know
  // "does this parcelId exist" (assertParcelExists), never the real
  // Parcel entity's own relation graph (Order/Shipment/User/SuperAgent).
  const mkParcel = async () => {
    const [{ id }] = await ds.query(
      `INSERT INTO public.parcel ("trackingNumber","originCity","destinationCity") VALUES ($1,'Mbagala','Bunju') RETURNING id`,
      [`KTX-C3-${++parcelSeq}`],
    );
    return { id: id as number };
  };
  const addStop = (userId: number, routeId: number, sequence: number, locationLabel: string, extra: Record<string, unknown> = {}) =>
    runService.addRouteStop(userId, routeId, { sequence, locationLabel, ...extra });

  // Builds the canonical pilot proof-case Run: Kariakoo -> Mbagala -> Ubungo -> Mbezi -> Bunju.
  const mkPilotRun = async (userId: number, providerId: number) => {
    const r = await mkRoute(providerId);
    const kariakoo = await addStop(userId, r.id, 0, 'Kariakoo');
    const mbagala = await addStop(userId, r.id, 1, 'Mbagala');
    const ubungo = await addStop(userId, r.id, 2, 'Ubungo');
    const mbezi = await addStop(userId, r.id, 3, 'Mbezi');
    const bunju = await addStop(userId, r.id, 4, 'Bunju');
    const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
    const stops = await runService.getRunStops(run.id);
    const byLabel = (label: string) => stops.find((s) => s.locationLabel === label)!;
    return { run, stops: { kariakoo: byLabel('Kariakoo'), mbagala: byLabel('Mbagala'), ubungo: byLabel('Ubungo'), mbezi: byLabel('Mbezi'), bunju: byLabel('Bunju') } };
  };

  beforeAll(async () => {
    const client = new Client(config!);
    await client.connect();
    await resetB5BTestSchema(client);
    await client.end();

    ds = new DataSource({
      type: 'postgres', host: config!.host, port: config!.port, username: config!.user, password: config!.password,
      database: config!.database, synchronize: true, extra: { max: 20 },
      entities: [...B5B_BASE_ENTITIES, TransportRoute, RouteStop, TransportRun, TransportRunStop, Vehicle,
        ParcelRunAssignment, ParcelCustodyEvent, SuperAgentHandlingRate, SuperAgentHandlingEarning,
        SuperAgentHandlingEarningObligation, SuperAgentCashCollection, ActivityEvent],
    });
    await ds.initialize();
    await ensureRouteStopDeferrableSequenceConstraint((sql) => ds.query(sql));
    await ensureSuperAgentHandlingRateNoOverlapConstraint((sql) => ds.query(sql));
    await ensureSuperAgentEconomicLedgersImmutable((sql) => ds.query(sql));
    // Bare stand-in table -- see mkParcel()'s own comment for why the real
    // Parcel entity (and its Order/Shipment/User/SuperAgent relation graph)
    // isn't registered here at all. Stage 3S-C8 added status/
    // destinationSuperAgentId/arrivedAtHubTime/weightKg columns -- confirmReceipt
    // and assertRunCapacity now read/write them via raw SQL (never the ORM),
    // so this stub needs them too or those new code paths would hit
    // "column does not exist" even in tests that never touch C8 behavior.
    await ds.query(`CREATE TABLE public.parcel (
      id SERIAL PRIMARY KEY, "trackingNumber" varchar, "originCity" varchar, "destinationCity" varchar,
      status varchar DEFAULT 'pending', "destinationSuperAgentId" integer, "arrivedAtHubTime" timestamp,
      "weightKg" decimal(8,2), "journeySelectionId" integer NULL, "shipmentId" integer NULL
    )`);
    // Direct-booking authority reads Parcel -> Shipment.providerId (a bare stand-in, like parcel).
    await ds.query(`CREATE TABLE public.shipment (id SERIAL PRIMARY KEY, "providerId" integer NULL)`);
    await ds.query(`CREATE TABLE public.journey_selection (
      id integer PRIMARY KEY, status varchar(24) NOT NULL
    )`);
    await ds.query(`CREATE TABLE public.journey_leg (
      id serial PRIMARY KEY, "journeySelectionId" integer NOT NULL, sequence integer NOT NULL,
      type varchar(24) NOT NULL, "providerId" integer, "routeId" integer, "runId" integer,
      "loadRouteStopId" integer, "unloadRouteStopId" integer
    )`);
    // Stage 3S-C8: markLoaded/markUnloaded/confirmReceipt now also write a
    // ParcelTracking row -- a bare stand-in table for the same reason as
    // parcel above (the real entity is a relation off Parcel).
    await ds.query(`CREATE TABLE public.parcel_tracking (
      id SERIAL PRIMARY KEY, "parcelId" integer, status varchar, city varchar, note text,
      "updatedBy" varchar, "handlerPhone" varchar, "handlerLocation" varchar, "handlerType" varchar,
      "createdAt" timestamp NOT NULL DEFAULT now()
    )`);
    // The movement tender the service now reads and writes (added after this suite was written;
    // same fixture as van-pilot-c8, owner 2026-11-09: repair the baseline).
    await ds.query(`CREATE TABLE public.parcel_movement_tender (
      id SERIAL PRIMARY KEY, "parcelId" integer NOT NULL, "transportProviderId" integer NOT NULL,
      "runId" integer NULL, "loadRunStopId" integer NULL, "releasingSuperAgentId" integer NULL,
      source varchar(32) NOT NULL, status varchar(16) NOT NULL DEFAULT 'open',
      "issuedByUserId" integer NULL, "issuedByRoleType" varchar(32) NULL,
      "idempotencyKey" varchar(128) NOT NULL UNIQUE, "expiresAt" timestamp NULL,
      "consumedByParcelRunAssignmentId" integer NULL UNIQUE, "consumedAt" timestamp NULL,
      "createdAt" timestamp NOT NULL DEFAULT now()
    )`);
    await ds.query(`CREATE TABLE public.parcel_movement_exception (
      id SERIAL PRIMARY KEY, "assignmentId" integer NOT NULL, "parcelId" integer NOT NULL,
      "runId" integer NOT NULL, "superAgentId" integer NOT NULL, "reportedByUserId" integer NOT NULL,
      "actualHoldingSuperAgentId" integer NULL,
      kind varchar(32) NOT NULL CHECK (kind IN ('missing','damaged','wrong_office','other')),
      description text NOT NULL CHECK (length(trim(description)) BETWEEN 3 AND 4000),
      status varchar(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','investigating','resolved','closed')),
      "resolutionNote" text NULL, "resolvedByUserId" integer NULL, "resolvedAt" timestamptz NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now(), "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await ds.query(`CREATE UNIQUE INDEX "UQ_parcel_movement_exception_open_assignment"
      ON public.parcel_movement_exception ("assignmentId") WHERE status IN ('open','investigating')`);
    await new MakeShipmentProviderTenderGenerationSafe1788289200000().up(ds.createQueryRunner() as any);

    providers = ds.getRepository(TransportProvider);
    routes = ds.getRepository(TransportRoute);
    routeStops = ds.getRepository(RouteStop);
    runs = ds.getRepository(TransportRun);
    runStops = ds.getRepository(TransportRunStop);

    const args: any[] = new Array(16).fill({}); // searchIndex was added before dataSource
    args[0] = providers; args[1] = routes; args[15] = ds; // dataSource moved to 15 when searchIndex was added at 14
    transport = new (TransportService as any)(...args);
    runService = new TransportRunService(routeStops, routes, runs, runStops, transport, { search: async () => [] } as any, ds);
    earningRepo = ds.getRepository(SuperAgentHandlingEarning);
    rateService = new SuperAgentHandlingRateService(ds.getRepository(SuperAgentHandlingRate), earningRepo);
    activityEventRepo = ds.getRepository(ActivityEvent);
    activityEventService = new ActivityEventService(activityEventRepo);
    earningService = new SuperAgentHandlingEarningService(ds.getRepository(ParcelCustodyEvent), earningRepo, rateService, ds, activityEventService);
    obligationRepo = ds.getRepository(SuperAgentHandlingEarningObligation);
    obligationService = new SuperAgentHandlingEarningObligationService(obligationRepo, earningService, activityEventService, ds);
    assignmentService = new ParcelRunAssignmentService(
      ds.getRepository(ParcelRunAssignment), runs, runStops, transport, ds, obligationService,
    );
    // Movement authority (added after these suites were written): a carrier may only load a parcel
    // it holds an open tender for. The suites test run/stop rules, so each assignment first gets an
    // open release tender for the Run's own provider (owner 2026-11-09: repair the baseline).
    const assignWithoutTender = assignmentService.createAssignment.bind(assignmentService);
    (assignmentService as any).createAssignment = async (userId: number, dto: any, ...rest: any[]) => {
      const [run] = await ds.query(`SELECT "providerId" FROM public.transport_run WHERE id = $1`, [dto?.runId]);
      const [stop] = await ds.query(`SELECT "superAgentId" FROM public.transport_run_stop WHERE id = $1`, [dto?.loadRunStopId]);
      const [open] = run && dto?.parcelId ? await ds.query(
        `SELECT id FROM public.parcel_movement_tender WHERE "parcelId" = $1 AND "transportProviderId" = $2 AND status = 'open'`,
        [dto.parcelId, run.providerId]) : [];
      if (run && dto?.parcelId && !open) {
        // Released by the hub at the load stop (or by no hub at a plain stop), like a real release.
        await ds.query(
          `INSERT INTO public.parcel_movement_tender ("parcelId", "transportProviderId", "releasingSuperAgentId", source, status, "idempotencyKey")
           VALUES ($1, $2, $3, 'super_agent_release', 'open', $4)`,
          [dto.parcelId, run.providerId, stop?.superAgentId ?? null, `test-release:${dto.parcelId}:${run.providerId}:${Date.now()}:${Math.random()}`],
        );
      }
      return assignWithoutTender(userId, dto, ...rest);
    };
  });

  afterAll(async () => { if (ds) await ds.destroy().catch(() => {}); });

  beforeEach(async () => {
    // TRUNCATE, not DELETE -- the earning ledger's own immutability trigger
    // makes a plain DELETE impossible once any row exists; test-harness-only.
    await ds.query(`TRUNCATE TABLE public.super_agent_handling_earning RESTART IDENTITY CASCADE`);
    await ds.query(`DELETE FROM public.super_agent_handling_rate`);
    await ds.query(`DELETE FROM public.parcel_custody_event`);
    await ds.query(`DELETE FROM public.parcel_run_assignment`);
    await ds.query(`TRUNCATE TABLE public.transport_run_stop RESTART IDENTITY CASCADE`);
    await ds.query(`TRUNCATE TABLE public.transport_run RESTART IDENTITY CASCADE`);
    await ds.query(`DELETE FROM public.route_stop`);
    await ds.query(`DELETE FROM public.transport_route`);
    await ds.query(`DELETE FROM public.activity_events`);
    await ds.query(`DELETE FROM public.transport_provider`);
    await ds.query(`DELETE FROM public.parcel_tracking`);
    await ds.query(`DELETE FROM public.parcel`);
    await ds.query(`DELETE FROM public.journey_leg`);
    await ds.query(`DELETE FROM public.parcel_movement_tender`);
    await ds.query(`DELETE FROM public.journey_selection`);
    await ds.query(`DELETE FROM public.super_agent`);
  });

  // ── the central invariant ──────────────────────────────────────────────────
  it('CRITICAL PROOF CASE: a Kariakoo-origin Run carries a Mbagala->Bunju parcel leg without implying the parcel started at Kariakoo', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel(); // originCity: Mbagala, destinationCity: Bunju

    const assignment = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });

    expect(assignment.loadRunStopId).toBe(stops.mbagala.id);
    expect(assignment.unloadRunStopId).toBe(stops.bunju.id);
    expect(assignment.loadRunStopId).not.toBe(run.id); // sanity: never conflated with the run's own identity
    expect(assignment.status).toBe(ParcelRunAssignmentStatus.SCHEDULED);
    // Nothing about this assignment references Kariakoo (the Run's own origin) at all.
  });

  it('the SAME Run simultaneously carries Kariakoo->Bunju, Kariakoo->Mbagala, and Mbagala->Bunju parcels', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const p1 = await mkParcel();
    const p2 = await mkParcel();
    const p3 = await mkParcel();

    const a1 = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: p1.id, loadRunStopId: stops.kariakoo.id, unloadRunStopId: stops.bunju.id });
    const a2 = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: p2.id, loadRunStopId: stops.kariakoo.id, unloadRunStopId: stops.mbagala.id });
    const a3 = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: p3.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });

    const all = await assignmentService.getAssignmentsForRun(run.id);
    expect(all.map((a) => a.id).sort()).toEqual([a1.id, a2.id, a3.id].sort());
  });

  it('L5 rejects a provider/run that is not authorized by the committed Journey transport leg', async () => {
    const selected = await mkProviderWithUser();
    const stranger = await mkProviderWithUser();
    const selectedPilot = await mkPilotRun(selected.userId, selected.provider.id);
    const strangerPilot = await mkPilotRun(stranger.userId, stranger.provider.id);
    const parcel = await mkParcel();
    await ds.query(`INSERT INTO public.journey_selection (id,status) VALUES (501,'committed')`);
    await ds.query(`INSERT INTO public.journey_leg
      ("journeySelectionId",sequence,type,"providerId","routeId","runId")
      VALUES (501,1,'transport',$1,$2,$3)`,
      [selected.provider.id, selectedPilot.run.routeId, selectedPilot.run.id]);
    await ds.query(`UPDATE public.parcel SET "journeySelectionId"=501 WHERE id=$1`, [parcel.id]);

    await expect(assignmentService.createAssignment(stranger.userId, {
      runId: strangerPilot.run.id, parcelId: parcel.id,
      loadRunStopId: strangerPilot.stops.mbagala.id, unloadRunStopId: strangerPilot.stops.bunju.id,
    })).rejects.toThrow(ForbiddenException);
  });

  it('L5 accepts the provider/run frozen by the committed Journey transport leg', async () => {
    const selected = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(selected.userId, selected.provider.id);
    const parcel = await mkParcel();
    await ds.query(`INSERT INTO public.journey_selection (id,status) VALUES (502,'committed')`);
    await ds.query(`INSERT INTO public.journey_leg
      ("journeySelectionId",sequence,type,"providerId","routeId","runId")
      VALUES (502,1,'transport',$1,$2,$3)`, [selected.provider.id, run.routeId, run.id]);
    await ds.query(`UPDATE public.parcel SET "journeySelectionId"=502 WHERE id=$1`, [parcel.id]);

    const assignment = await assignmentService.createAssignment(selected.userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });
    expect(assignment.runId).toBe(run.id);
  });

  // ── ordering invariant ─────────────────────────────────────────────────────
  it('rejects an assignment where the load stop does not come before the unload stop', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();

    await expect(assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.bunju.id, unloadRunStopId: stops.mbagala.id, // reversed
    })).rejects.toThrow(BadRequestException);
    await expect(assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.mbagala.id, // identical
    })).rejects.toThrow(BadRequestException);
  });

  it('rejects a LOAD stop from a different Run even when the unload stop is genuinely on the selected Run', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run: run1, stops: stops1 } = await mkPilotRun(userId, provider.id);
    const { stops: stops2 } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();

    await expect(assignmentService.createAssignment(userId, {
      runId: run1.id, parcelId: parcel.id, loadRunStopId: stops2.mbagala.id, unloadRunStopId: stops1.bunju.id,
    })).rejects.toThrow(BadRequestException);
  });

  it('rejects an UNLOAD stop from a different Run even when the load stop is genuinely on the selected Run', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run: run1, stops: stops1 } = await mkPilotRun(userId, provider.id);
    const { stops: stops2 } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();

    await expect(assignmentService.createAssignment(userId, {
      runId: run1.id, parcelId: parcel.id, loadRunStopId: stops1.mbagala.id, unloadRunStopId: stops2.bunju.id,
    })).rejects.toThrow(BadRequestException);
  });

  // ── ownership ──────────────────────────────────────────────────────────────
  it('a provider cannot assign a parcel to a Run they do not own', async () => {
    const owner = await mkProviderWithUser();
    const stranger = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(owner.userId, owner.provider.id);
    const parcel = await mkParcel();

    await expect(assignmentService.createAssignment(stranger.userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    })).rejects.toThrow(NotFoundException);
  });

  // ── idempotency + conflict ─────────────────────────────────────────────────
  it('a repeat request for the SAME parcel/run/stops is idempotent -- returns the same row, not a second one', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const dto = { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id };

    const first = await assignmentService.createAssignment(userId, dto);
    const second = await assignmentService.createAssignment(userId, dto);
    expect(second.id).toBe(first.id);
    const all = await assignmentService.getAssignmentsForRun(run.id);
    expect(all).toHaveLength(1);
  });

  it('a DIFFERENT request for a parcel that already has an active assignment is rejected as a conflict', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });

    await expect(assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.kariakoo.id, unloadRunStopId: stops.mbagala.id, // a different leg, same parcel
    })).rejects.toThrow(ConflictException);
  });

  it('once the prior assignment reaches a TERMINAL state, the same parcel can be assigned again', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const first = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });
    await assignmentService.cancelAssignment(userId, first.id);

    const second = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.kariakoo.id, unloadRunStopId: stops.mbezi.id,
    });
    expect(second.id).not.toBe(first.id);
  });

  // ── lifecycle ──────────────────────────────────────────────────────────────
  it('scheduled -> loaded -> unloaded transitions correctly, each idempotent on repeat', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });

    const loaded = await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);
    expect(loaded.status).toBe(ParcelRunAssignmentStatus.LOADED);
    expect(loaded.loadedAt).not.toBeNull();
    const loadedAgain = await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id); // idempotent
    expect(loadedAgain.loadedAt!.getTime()).toBe(loaded.loadedAt!.getTime());

    const unloaded = await assignmentService.markUnloaded(mkRoleContext(userId, provider.id), a.id);
    expect(unloaded.status).toBe(ParcelRunAssignmentStatus.UNLOADED);
    expect(unloaded.unloadedAt).not.toBeNull();
    const unloadedAgain = await assignmentService.markUnloaded(mkRoleContext(userId, provider.id), a.id); // idempotent
    expect(unloadedAgain.unloadedAt!.getTime()).toBe(unloaded.unloadedAt!.getTime());
  });

  it('rejects marking unloaded before loaded, and rejects loading a cancelled assignment', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel1 = await mkParcel();
    const a1 = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel1.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });
    await expect(assignmentService.markUnloaded(mkRoleContext(userId, provider.id), a1.id)).rejects.toThrow(ConflictException);

    const parcel2 = await mkParcel();
    const a2 = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel2.id, loadRunStopId: stops.kariakoo.id, unloadRunStopId: stops.mbezi.id });
    await assignmentService.cancelAssignment(userId, a2.id);
    await expect(assignmentService.markLoaded(mkRoleContext(userId, provider.id), a2.id)).rejects.toThrow(ConflictException);
  });

  it('cancelling a scheduled assignment releases its consumed tender for a replacement assignment', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const [tender] = await ds.query(
      `INSERT INTO public.parcel_movement_tender
        ("parcelId","transportProviderId","runId","loadRunStopId","source","status","issuedByUserId","issuedByRoleType","idempotencyKey")
       VALUES ($1,$2,$3,$4,'shipment_provider_booking','open',$5,'transport_provider',$6) RETURNING id`,
      [parcel.id, provider.id, run.id, stops.mbagala.id, userId, `cancel-retry:${parcel.id}`],
    );
    const first = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });
    const [consumed] = await ds.query(
      `SELECT status, "consumedByParcelRunAssignmentId" FROM public.parcel_movement_tender WHERE id=$1`, [tender.id],
    );
    expect(consumed.status).toBe('consumed');
    expect(Number(consumed.consumedByParcelRunAssignmentId)).toBe(first.id);

    await assignmentService.cancelAssignment(userId, first.id);
    const [released] = await ds.query(
      `SELECT status, "consumedByParcelRunAssignmentId", "consumedAt" FROM public.parcel_movement_tender WHERE id=$1`, [tender.id],
    );
    expect(released.status).toBe('open');
    expect(released.consumedByParcelRunAssignmentId).toBeNull();
    expect(released.consumedAt).toBeNull();

    const second = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.mbezi.id,
    });
    expect(second.id).not.toBe(first.id);
    const [reconsumed] = await ds.query(
      `SELECT status, "consumedByParcelRunAssignmentId" FROM public.parcel_movement_tender WHERE id=$1`, [tender.id],
    );
    expect(reconsumed.status).toBe('consumed');
    expect(Number(reconsumed.consumedByParcelRunAssignmentId)).toBe(second.id);
  });
  it('cancelling an assignment on a closed Run does not reopen its consumed tender', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const [tender] = await ds.query(
      `INSERT INTO public.parcel_movement_tender
        ("parcelId","transportProviderId","runId","loadRunStopId","source","status","issuedByUserId","issuedByRoleType","idempotencyKey")
       VALUES ($1,$2,$3,$4,'shipment_provider_booking','open',$5,'transport_provider',$6) RETURNING id`,
      [parcel.id, provider.id, run.id, stops.mbagala.id, userId, `closed-run-cancel:${parcel.id}`],
    );
    const assignment = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });
    await ds.query(`UPDATE public.transport_run SET status='closed' WHERE id=$1`, [run.id]);

    await assignmentService.cancelAssignment(userId, assignment.id);
    const [result] = await ds.query(
      `SELECT status, "consumedByParcelRunAssignmentId" FROM public.parcel_movement_tender WHERE id=$1`,
      [tender.id],
    );
    expect(result.status).toBe('cancelled');
    expect(Number(result.consumedByParcelRunAssignmentId)).toBe(assignment.id);
  });

  it('an expired open tender cannot authorize a new Run assignment', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const [tender] = await ds.query(
      `INSERT INTO public.parcel_movement_tender
        ("parcelId","transportProviderId","runId","loadRunStopId","source","status","issuedByUserId","issuedByRoleType","idempotencyKey","expiresAt")
       VALUES ($1,$2,$3,$4,'super_agent_release','open',$5,'super_agent',$6,now()-interval '1 minute') RETURNING id`,
      [parcel.id, provider.id, run.id, stops.mbagala.id, userId, `expired-assignment:${parcel.id}`],
    );

    await expect(assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    })).rejects.toThrow(ForbiddenException);

    const [unchanged] = await ds.query(
      `SELECT status, "consumedByParcelRunAssignmentId" FROM public.parcel_movement_tender WHERE id=$1`,
      [tender.id],
    );
    expect(unchanged.status).toBe('open');
    expect(unchanged.consumedByParcelRunAssignmentId).toBeNull();
  });

  it('tender expiry after acceptance does not block the already-authorized physical load', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const [tender] = await ds.query(
      `INSERT INTO public.parcel_movement_tender
        ("parcelId","transportProviderId","runId","loadRunStopId","source","status","issuedByUserId","issuedByRoleType","idempotencyKey","expiresAt")
       VALUES ($1,$2,$3,$4,'super_agent_release','open',$5,'super_agent',$6,now()+interval '1 hour') RETURNING id`,
      [parcel.id, provider.id, run.id, stops.mbagala.id, userId, `accepted-before-expiry:${parcel.id}`],
    );
    const assignment = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });
    await ds.query(
      `UPDATE public.parcel_movement_tender SET "expiresAt"=now()-interval '1 minute' WHERE id=$1`,
      [tender.id],
    );

    const loaded = await assignmentService.markLoaded(mkRoleContext(userId, provider.id), assignment.id);
    expect(loaded.status).toBe(ParcelRunAssignmentStatus.LOADED);
  });

  it('cancelAssignment refuses a LOADED assignment (only scheduled can be retracted this way)', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });
    await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);

    await expect(assignmentService.cancelAssignment(userId, a.id)).rejects.toThrow(ConflictException);
  });

  it('a stranger cannot transition an assignment on a Run they do not own', async () => {
    const owner = await mkProviderWithUser();
    const stranger = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(owner.userId, owner.provider.id);
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(owner.userId, { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });

    await expect(assignmentService.markLoaded(mkRoleContext(stranger.userId, stranger.provider.id), a.id)).rejects.toThrow(ForbiddenException);
    // Stage 3S-C4: a rejected, unauthorized transition attempt must leave
    // ZERO trace in the canonical custody ledger -- it never happened.
    expect((await ds.query(`SELECT count(*)::int AS n FROM public.parcel_custody_event`))[0].n).toBe(0);
  });

  // ── immutable snapshot reference, and zero unrelated side effects ─────────
  it('assignment stop references remain valid and unaffected after the reusable Route is edited', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });

    // Edit the reusable Route's stops after the assignment was created.
    const liveMbagala = (await runService.listRouteStops(userId, (await routes.findOneOrFail({ where: { providerId: provider.id } })).id))
      .find((s) => s.locationLabel === 'Mbagala')!;
    await runService.updateRouteStop(userId, liveMbagala.routeId, liveMbagala.id, { locationLabel: 'Mbagala Renamed' });

    const reread = await ds.getRepository(ParcelRunAssignment).findOneOrFail({ where: { id: a.id } });
    expect(reread.loadRunStopId).toBe(stops.mbagala.id); // the assignment's own reference is completely unaffected
  });

  it('createAssignment and lifecycle transitions never touch RouteStop/TransportRunStop rows or Shipment/TransportQuote', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const before = (await runService.getRunStops(run.id)).map((s) => ({ id: s.id, seq: s.sequence }));

    const a = await assignmentService.createAssignment(userId, { runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id });
    await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);
    await assignmentService.markUnloaded(mkRoleContext(userId, provider.id), a.id);

    const after = (await runService.getRunStops(run.id)).map((s) => ({ id: s.id, seq: s.sequence }));
    expect(after).toEqual(before);
  });

  // ── Stage 3S-C4: custody evidence integration ──────────────────────────────
  it('markLoaded at a Super Agent stop records a real Super Agent -> Provider custody handoff, correctly identifying that Super Agent', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const hub = await mkSuperAgent();
    const r = await mkRoute(provider.id);
    await addStop(userId, r.id, 0, 'Kariakoo', { superAgentId: hub.id });
    await addStop(userId, r.id, 1, 'Bunju');
    const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
    const createdStops = await runService.getRunStops(run.id);
    const loadStop = createdStops.find((s) => s.locationLabel === 'Kariakoo')!;
    const unloadStop = createdStops.find((s) => s.locationLabel === 'Bunju')!;
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
    });

    await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);

    const events = await ds.query(`SELECT * FROM public.parcel_custody_event WHERE "parcelId" = $1`, [parcel.id]);
    expect(events).toHaveLength(1);
    expect(events[0].eventKind).toBe('parcel_run_loaded');
    expect(events[0].operationKey).toBe(`parcel-run-loaded:${a.id}`);
    expect(events[0].fromCustodianType).toBe('super_agent');
    expect(events[0].fromCustodianId).toBe(hub.id); // the CORRECT Super Agent, not any other
    expect(events[0].toCustodianType).toBe('transport_provider');
    expect(events[0].toCustodianId).toBe(provider.id);
    expect(events[0].assignmentType).toBe('parcel_run_assignment');
    expect(events[0].assignmentId).toBe(a.id);
  });

  it('markLoaded at an ordinary (non-Super-Agent) stop never manufactures a fake Super Agent handling event', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id); // no stop here has a superAgentId
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });

    await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);

    const events = await ds.query(`SELECT * FROM public.parcel_custody_event WHERE "parcelId" = $1`, [parcel.id]);
    expect(events).toHaveLength(1); // a real custody event is still written -- the provider genuinely takes custody
    expect(events[0].fromCustodianType).toBeNull(); // but no Super Agent is fabricated
    expect(events[0].fromCustodianId).toBeNull();
    expect(events[0].toCustodianType).toBe('transport_provider');
  });

  it('markUnloaded at a destination Super Agent stop releases the provider\'s own custody WITHOUT yet claiming Super Agent receipt (Stage 3S-C6)', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const originHub = await mkSuperAgent();
    const destHub = await mkSuperAgent();
    const r = await mkRoute(provider.id);
    await addStop(userId, r.id, 0, 'Kariakoo', { superAgentId: originHub.id });
    await addStop(userId, r.id, 1, 'Bunju', { superAgentId: destHub.id });
    const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
    const createdStops = await runService.getRunStops(run.id);
    const loadStop = createdStops.find((s) => s.locationLabel === 'Kariakoo')!;
    const unloadStop = createdStops.find((s) => s.locationLabel === 'Bunju')!;
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
    });
    await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);

    await assignmentService.markUnloaded(mkRoleContext(userId, provider.id), a.id);

    const events = await ds.query(
      `SELECT * FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_unloaded'`, [parcel.id]);
    expect(events).toHaveLength(1);
    expect(events[0].operationKey).toBe(`parcel-run-unloaded:${a.id}`);
    expect(events[0].fromCustodianType).toBe('transport_provider');
    expect(events[0].fromCustodianId).toBe(provider.id);
    expect(events[0].toCustodianType).toBeNull(); // NOT yet claimed -- see Stage 3S-C6's own confirmReceipt
    expect(events[0].toCustodianId).toBeNull();
    expect(events[0].hubId).toBe(destHub.id); // informational only -- which hub is EXPECTED, not confirmed
    expect(events[0].assignmentType).toBe('parcel_run_assignment');
    expect(await earningRepo.count()).toBe(0); // no earning yet -- nothing has qualified
  });

  // ── Stage 3S-C6 correction: a parcel must not be reassignable while its
  // prior Super Agent receipt is still unconfirmed ──────────────────────────
  it('createAssignment rejects reassigning a parcel while its prior Super Agent receipt at an unloaded stop remains unconfirmed', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const destHub = await mkSuperAgent();
    const r = await mkRoute(provider.id);
    await addStop(userId, r.id, 0, 'Kariakoo');
    await addStop(userId, r.id, 1, 'Bunju', { superAgentId: destHub.id });
    const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
    const createdStops = await runService.getRunStops(run.id);
    const loadStop = createdStops.find((s) => s.locationLabel === 'Kariakoo')!;
    const unloadStop = createdStops.find((s) => s.locationLabel === 'Bunju')!;
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
    });
    const context = mkRoleContext(userId, provider.id);
    await assignmentService.markLoaded(context, a.id);
    await assignmentService.markUnloaded(context, a.id); // UNLOADED, but destHub never confirmed receipt

    // A brand-new Run for the SAME parcel -- as if it were being (wrongly)
    // dispatched onward before the receiving Super Agent ever confirmed it
    // actually arrived.
    const r2 = await mkRoute(provider.id);
    await addStop(userId, r2.id, 0, 'Bunju');
    await addStop(userId, r2.id, 1, 'Ubungo');
    const run2 = await runService.createRun(userId, { routeId: r2.id, scheduledDeparture: new Date(Date.now() + 172800000) });
    const stops2 = await runService.getRunStops(run2.id);

    await expect(assignmentService.createAssignment(userId, {
      runId: run2.id, parcelId: parcel.id,
      loadRunStopId: stops2.find((s) => s.locationLabel === 'Bunju')!.id,
      unloadRunStopId: stops2.find((s) => s.locationLabel === 'Ubungo')!.id,
    })).rejects.toThrow(ConflictException);

    expect(await assignmentService.getActiveAssignmentForParcel(parcel.id)).toMatchObject({ id: a.id });
  });

  it('createAssignment still allows reassigning a parcel unloaded at an ORDINARY (non-Super-Agent) stop -- nothing pending confirmation there', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id); // no stop here has a superAgentId
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });
    const context = mkRoleContext(userId, provider.id);
    await assignmentService.markLoaded(context, a.id);
    await assignmentService.markUnloaded(context, a.id);

    expect(await assignmentService.getActiveAssignmentForParcel(parcel.id)).toBeNull();

    const r2 = await mkRoute(provider.id);
    await addStop(userId, r2.id, 0, 'Bunju');
    await addStop(userId, r2.id, 1, 'Ubungo');
    const run2 = await runService.createRun(userId, { routeId: r2.id, scheduledDeparture: new Date(Date.now() + 172800000) });
    const stops2 = await runService.getRunStops(run2.id);

    const a2 = await assignmentService.createAssignment(userId, {
      runId: run2.id, parcelId: parcel.id,
      loadRunStopId: stops2.find((s) => s.locationLabel === 'Bunju')!.id,
      unloadRunStopId: stops2.find((s) => s.locationLabel === 'Ubungo')!.id,
    });
    expect(a2.id).not.toBe(a.id);
  });

  it('createAssignment allows reassigning a parcel once its Super Agent receipt has been CONFIRMED -- RECEIVED frees it for a new leg', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const destHub = await mkSuperAgent();
    const r = await mkRoute(provider.id);
    await addStop(userId, r.id, 0, 'Kariakoo');
    await addStop(userId, r.id, 1, 'Bunju', { superAgentId: destHub.id });
    const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
    const createdStops = await runService.getRunStops(run.id);
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id,
      loadRunStopId: createdStops.find((s) => s.locationLabel === 'Kariakoo')!.id,
      unloadRunStopId: createdStops.find((s) => s.locationLabel === 'Bunju')!.id,
    });
    const context = mkRoleContext(userId, provider.id);
    await assignmentService.markLoaded(context, a.id);
    await assignmentService.markUnloaded(context, a.id);
    await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), a.id);

    expect(await assignmentService.getActiveAssignmentForParcel(parcel.id)).toBeNull();

    const r2 = await mkRoute(provider.id);
    await addStop(userId, r2.id, 0, 'Bunju');
    await addStop(userId, r2.id, 1, 'Ubungo');
    const run2 = await runService.createRun(userId, { routeId: r2.id, scheduledDeparture: new Date(Date.now() + 172800000) });
    const stops2 = await runService.getRunStops(run2.id);

    const a2 = await assignmentService.createAssignment(userId, {
      runId: run2.id, parcelId: parcel.id,
      loadRunStopId: stops2.find((s) => s.locationLabel === 'Bunju')!.id,
      unloadRunStopId: stops2.find((s) => s.locationLabel === 'Ubungo')!.id,
    });
    expect(a2.id).not.toBe(a.id);
  });

  // ── Stage 3S-C6: receiver-confirmed handoffs + automatic commission ────────
  describe('confirmReceipt (Stage 3S-C6)', () => {
    const mkUnloadedAssignmentAtSuperAgentStop = async () => {
      const { userId, provider } = await mkProviderWithUser();
      const destHub = await mkSuperAgent();
      const r = await mkRoute(provider.id);
      await addStop(userId, r.id, 0, 'Kariakoo');
      await addStop(userId, r.id, 1, 'Bunju', { superAgentId: destHub.id });
      const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
      const createdStops = await runService.getRunStops(run.id);
      const loadStop = createdStops.find((s) => s.locationLabel === 'Kariakoo')!;
      const unloadStop = createdStops.find((s) => s.locationLabel === 'Bunju')!;
      const parcel = await mkParcel();
      const a = await assignmentService.createAssignment(userId, {
        runId: run.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
      });
      await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);
      await assignmentService.markUnloaded(mkRoleContext(userId, provider.id), a.id);
      return { userId, provider, destHub, run, parcel, assignment: a };
    };

    it('Super Agent pending-receipt inbox lists only unloaded parcels assigned to that hub', async () => {
    const first = await mkUnloadedAssignmentAtSuperAgentStop();
    const second = await mkUnloadedAssignmentAtSuperAgentStop();

    const firstInbox = await assignmentService.listPendingReceiptsForSuperAgent(
      mkSuperAgentRoleContext(first.destHub.userId, first.destHub.id),
    );
    const secondInbox = await assignmentService.listPendingReceiptsForSuperAgent(
      mkSuperAgentRoleContext(second.destHub.userId, second.destHub.id),
    );

    expect(firstInbox.map((row) => Number(row.assignmentId))).toContain(first.assignment.id);
    expect(firstInbox.map((row) => Number(row.assignmentId))).not.toContain(second.assignment.id);
    expect(secondInbox.map((row) => Number(row.assignmentId))).toContain(second.assignment.id);
    expect(secondInbox.map((row) => Number(row.assignmentId))).not.toContain(first.assignment.id);
  });

  it('reports a missing parcel without confirming receipt or changing custody', async () => {
    const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const beforeEvents = await ds.getRepository(ParcelCustodyEvent).count({ where: { parcelId: parcel.id } });
    const report = await assignmentService.reportMovementException(
      mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id,
      { kind: 'missing', description: 'Carrier reports unload but parcel is not physically present' },
    );
    expect(report.kind).toBe('missing');
    expect(report.status).toBe('open');
    const persisted = await ds.getRepository(ParcelRunAssignment).findOneByOrFail({ id: assignment.id });
    expect(persisted.status).toBe(ParcelRunAssignmentStatus.UNLOADED);
    expect(await ds.getRepository(ParcelCustodyEvent).count({ where: { parcelId: parcel.id } })).toBe(beforeEvents);
    expect(await ds.getRepository(ParcelCustodyEvent).count({ where: { parcelId: parcel.id, eventKind: 'parcel_run_received' } })).toBe(0);
    expect(await ds.getRepository(ParcelCustodyEvent).count({ where: { parcelId: parcel.id, eventKind: 'destination_hub_received' } })).toBe(0);
    const queue = await assignmentService.listMovementExceptionsForSuperAgent(
      mkSuperAgentRoleContext(destHub.userId, destHub.id), 'open',
    );
    expect(queue.map((row) => Number(row.id))).toContain(Number(report.id));
    const adminQueue = await assignmentService.adminListMovementExceptions('open');
    expect(adminQueue.map((row) => Number(row.id))).toContain(Number(report.id));
    expect(adminQueue.find((row) => Number(row.id) === Number(report.id)).officeName).toBe('Hub');
  });

  it('resolves an open exception only when the receiving office confirms physical receipt', async () => {
    const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const ctx = mkSuperAgentRoleContext(destHub.userId, destHub.id);
    const report = await assignmentService.reportMovementException(ctx, assignment.id,
      { kind: 'missing', description: 'Parcel not initially found at the receiving office' });
    const before = await ds.query('SELECT status FROM public.parcel_movement_exception WHERE id=$1', [report.id]);
    expect(before[0].status).toBe('open');

    await assignmentService.confirmReceipt(ctx, assignment.id);
    const after = await ds.query('SELECT status, "resolutionNote", "resolvedByUserId", "resolvedAt" FROM public.parcel_movement_exception WHERE id=$1', [report.id]);
    expect(after[0].status).toBe('resolved');
    expect(after[0].resolutionNote).toContain('Physical receipt independently confirmed');
    expect(Number(after[0].resolvedByUserId)).toBe(ctx.userId);
    expect(after[0].resolvedAt).not.toBeNull();
    const assignmentAfter = await ds.getRepository(ParcelRunAssignment).findOneByOrFail({ id: assignment.id });
    expect(assignmentAfter.status).toBe(ParcelRunAssignmentStatus.RECEIVED);
    expect(await ds.getRepository(ParcelCustodyEvent).count({ where: { parcelId: parcel.id, eventKind: 'parcel_run_received' } })).toBe(1);
  });

  it('does not auto-resolve a damaged report merely because the receiving office confirms custody', async () => {
    const { destHub, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const ctx = mkSuperAgentRoleContext(destHub.userId, destHub.id);
    const report = await assignmentService.reportMovementException(ctx, assignment.id,
      { kind: 'damaged', description: 'Parcel arrived with visible damage to the outer packaging' });

    await assignmentService.confirmReceipt(ctx, assignment.id);

    const after = await ds.query(
      'SELECT status, "resolutionNote", "resolvedAt" FROM public.parcel_movement_exception WHERE id=$1',
      [report.id],
    );
    expect(after[0].status).toBe('open');
    expect(after[0].resolutionNote).toBeNull();
    expect(after[0].resolvedAt).toBeNull();
  });

  it('does not auto-resolve a wrong-office report without a documented custody correction', async () => {
    const { destHub, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const actualHub = await mkSuperAgent();
    const ctx = mkSuperAgentRoleContext(destHub.userId, destHub.id);
    const report = await assignmentService.reportMovementException(ctx, assignment.id,
      { kind: 'wrong_office', description: 'Carrier reports delivery to a different office', actualHoldingSuperAgentId: actualHub.id });
    expect(Number(report.actualHoldingSuperAgentId)).toBe(actualHub.id);
    const incoming = await assignmentService.listIncomingWrongOfficeReports(
      mkSuperAgentRoleContext(actualHub.userId, actualHub.id),
    );
    expect(incoming.map((row) => Number(row.id))).toContain(Number(report.id));
    const unrelatedIncoming = await assignmentService.listIncomingWrongOfficeReports(ctx);
    expect(unrelatedIncoming.map((row) => Number(row.id))).not.toContain(Number(report.id));

    await assignmentService.confirmReceipt(ctx, assignment.id);

    const after = await ds.query(
      'SELECT status, "resolutionNote", "resolvedAt" FROM public.parcel_movement_exception WHERE id=$1',
      [report.id],
    );
    expect(after[0].status).toBe('open');
    expect(after[0].resolutionNote).toBeNull();
    expect(after[0].resolvedAt).toBeNull();
  });

  it('accepts wrong-office custody only at the reported holding office and redirects the original assignment without claiming destination receipt', async () => {
    const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const actualHub = await mkSuperAgent();
    const expectedCtx = mkSuperAgentRoleContext(destHub.userId, destHub.id);
    const actualCtx = mkSuperAgentRoleContext(actualHub.userId, actualHub.id);
    const report = await assignmentService.reportMovementException(expectedCtx, assignment.id, {
      kind: 'wrong_office',
      description: 'Carrier delivered parcel to another Kentexa office',
      actualHoldingSuperAgentId: actualHub.id,
    });

    await expect(assignmentService.acceptWrongOfficeRecovery(expectedCtx, report.id))
      .rejects.toBeInstanceOf(ForbiddenException);

    const accepted = await assignmentService.acceptWrongOfficeRecovery(actualCtx, report.id);
    expect(accepted.status).toBe(ParcelRunAssignmentStatus.REDIRECTED);
    expect(accepted.destinationReceiptConfirmed).toBe(false);

    const reread = await ds.getRepository(ParcelRunAssignment).findOneByOrFail({ id: assignment.id });
    expect(reread.status).toBe(ParcelRunAssignmentStatus.REDIRECTED);
    const exception = (await ds.query(
      'SELECT status, "resolvedByUserId", "resolutionNote" FROM public.parcel_movement_exception WHERE id=$1',
      [report.id],
    ))[0];
    expect(exception.status).toBe('resolved');
    expect(Number(exception.resolvedByUserId)).toBe(actualHub.userId);
    expect(exception.resolutionNote).toContain('Final-destination receipt remains unconfirmed');

    const events = await ds.query(
      'SELECT "eventKind", "toCustodianType", "toCustodianId", "assignmentId" FROM public.parcel_custody_event WHERE "parcelId"=$1 ORDER BY id ASC',
      [parcel.id],
    );
    expect(events.map((event: any) => event.eventKind)).toContain('parcel_run_unloaded');
    const recovery = events.find((event: any) => event.eventKind === 'wrong_office_recovery_received');
    expect(recovery).toBeDefined();
    expect(recovery.toCustodianType).toBe('super_agent');
    expect(Number(recovery.toCustodianId)).toBe(actualHub.id);
    expect(Number(recovery.assignmentId)).toBe(assignment.id);
    expect(events.map((event: any) => event.eventKind)).not.toContain('destination_hub_received');
    expect(await ds.getRepository(ParcelCustodyEvent).count({
      where: { parcelId: parcel.id, eventKind: 'wrong_office_recovery_received' },
    })).toBe(1);

    await expect(assignmentService.acceptWrongOfficeRecovery(actualCtx, report.id))
      .rejects.toBeInstanceOf(ConflictException);
  });

  it('allows the verified wrong-office holding hub to release the redirected parcel onto a new destination-bound Run', async () => {
    const { userId, provider, destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const actualHub = await mkSuperAgent();
    const expectedCtx = mkSuperAgentRoleContext(destHub.userId, destHub.id);
    const actualCtx = mkSuperAgentRoleContext(actualHub.userId, actualHub.id);
    const report = await assignmentService.reportMovementException(expectedCtx, assignment.id, {
      kind: 'wrong_office',
      description: 'Parcel physically delivered to the alternate office',
      actualHoldingSuperAgentId: actualHub.id,
    });
    await assignmentService.acceptWrongOfficeRecovery(actualCtx, report.id);

    const nextRoute = await mkRoute(provider.id);
    await addStop(userId, nextRoute.id, 0, 'Alternate holding office', { superAgentId: actualHub.id });
    await addStop(userId, nextRoute.id, 1, 'Original destination office', { superAgentId: destHub.id });
    const nextRun = await runService.createRun(userId, {
      routeId: nextRoute.id, scheduledDeparture: new Date(Date.now() + 172800000),
    });
    const stops = await runService.getRunStops(nextRun.id);
    const loadStop = stops.find((stop) => stop.locationLabel === 'Alternate holding office')!;
    const unloadStop = stops.find((stop) => stop.locationLabel === 'Original destination office')!;

    const tender = await assignmentService.tenderFromSuperAgent(actualCtx, {
      parcelId: parcel.id, transportProviderId: provider.id, runId: nextRun.id,
      loadRunStopId: loadStop.id, idempotencyKey: 'wrong-office-recovery:' + report.id + ':next-leg',
    });
    expect(tender.source).toBe('super_agent_release');
    expect(Number(tender.releasingSuperAgentId)).toBe(actualHub.id);

    const nextAssignment = await assignmentService.createAssignment(userId, {
      runId: nextRun.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
    });
    expect(nextAssignment.status).toBe(ParcelRunAssignmentStatus.SCHEDULED);
    expect(nextAssignment.id).not.toBe(assignment.id);
    const original = await ds.getRepository(ParcelRunAssignment).findOneByOrFail({ id: assignment.id });
    expect(original.status).toBe(ParcelRunAssignmentStatus.REDIRECTED);

    // Complete the second physical leg and independently confirm receipt.
    const providerCtx = mkRoleContext(userId, provider.id);
    await assignmentService.markLoaded(providerCtx, nextAssignment.id);
    await assignmentService.markUnloaded(providerCtx, nextAssignment.id);
    const received = await assignmentService.confirmReceipt(
      mkSuperAgentRoleContext(destHub.userId, destHub.id),
      nextAssignment.id,
    );
    expect(received.status).toBe(ParcelRunAssignmentStatus.RECEIVED);
    expect(received.receivedAt).not.toBeNull();

    const finalEvents = await ds.query(
      'SELECT "eventKind", "assignmentId" FROM public.parcel_custody_event WHERE "parcelId"=$1 ORDER BY id ASC',
      [parcel.id],
    );
    expect(finalEvents.filter((event: any) => event.eventKind === 'wrong_office_recovery_received')).toHaveLength(1);
    expect(finalEvents.filter((event: any) => event.eventKind === 'parcel_run_received')).toHaveLength(1);
    expect(finalEvents.filter((event: any) => event.eventKind === 'destination_hub_received')).toHaveLength(1);
    expect(Number(finalEvents.find((event: any) => event.eventKind === 'destination_hub_received').assignmentId)).toBe(nextAssignment.id);
  });
  it('keeps an exception-reported parcel blocked from a new Run until receipt is resolved', async () => {
    const { userId, provider, destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    await assignmentService.reportMovementException(
      mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id,
      { kind: 'missing', description: 'Parcel not present at the receiving counter' },
    );
    const nextRoute = await mkRoute(provider.id);
    await addStop(userId, nextRoute.id, 0, 'Bunju', { superAgentId: destHub.id });
    await addStop(userId, nextRoute.id, 1, 'Mbagala');
    const nextRun = await runService.createRun(userId, {
      routeId: nextRoute.id, scheduledDeparture: new Date(Date.now() + 172800000),
    });
    const stops = await runService.getRunStops(nextRun.id);
    const loadStop = stops.find((stop) => stop.locationLabel === 'Bunju')!;
    const unloadStop = stops.find((stop) => stop.locationLabel === 'Mbagala')!;
    await expect(assignmentService.createAssignment(userId, {
      runId: nextRun.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
    })).rejects.toBeInstanceOf(ConflictException);
    const unchanged = await ds.getRepository(ParcelRunAssignment).findOneByOrFail({ id: assignment.id });
    expect(unchanged.status).toBe(ParcelRunAssignmentStatus.UNLOADED);
  });

  it('rejects a duplicate open exception for the same assignment', async () => {
    const { destHub, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const ctx = mkSuperAgentRoleContext(destHub.userId, destHub.id);
    await assignmentService.reportMovementException(ctx, assignment.id,
      { kind: 'damaged', description: 'Parcel packaging visibly damaged' });
    await expect(assignmentService.reportMovementException(ctx, assignment.id,
      { kind: 'missing', description: 'Parcel cannot be located' })).rejects.toBeInstanceOf(ConflictException);
  });

  it('does not allow another Super Agent office to report or view an exception', async () => {
    const { destHub, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
    const otherHub = await mkSuperAgent();
    const otherCtx = mkSuperAgentRoleContext(otherHub.userId, otherHub.id);
    await expect(assignmentService.reportMovementException(otherCtx, assignment.id,
      { kind: 'wrong_office', description: 'Parcel delivered to another office', actualHoldingSuperAgentId: destHub.id })).rejects.toBeInstanceOf(ForbiddenException);
    const actualHub = await mkSuperAgent();
    const report = await assignmentService.reportMovementException(
      mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id,
      { kind: 'wrong_office', description: 'Parcel delivered to another office', actualHoldingSuperAgentId: actualHub.id },
    );
    const otherQueue = await assignmentService.listMovementExceptionsForSuperAgent(otherCtx);
    expect(otherQueue.map((row) => Number(row.id))).not.toContain(Number(report.id));
  });

  it('intermediate hub receipt records the handoff but does not claim final-destination arrival', async () => {
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      const finalHub = await mkSuperAgent();
      await ds.query('UPDATE public.parcel SET "destinationSuperAgentId"=$1 WHERE id=$2', [finalHub.id, parcel.id]);

      const received = await assignmentService.confirmReceipt(
        mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id,
      );
      expect(received.status).toBe(ParcelRunAssignmentStatus.RECEIVED);

      const parcelRow = (await ds.query(
        'SELECT status,"destinationSuperAgentId" FROM public.parcel WHERE id=$1', [parcel.id],
      ))[0];
      expect(parcelRow.destinationSuperAgentId).toBe(finalHub.id);
      expect(parcelRow.status).toBe('pending');
      expect(await ds.getRepository(ParcelCustodyEvent).count({
        where: { parcelId: parcel.id, eventKind: 'destination_hub_received' },
      })).toBe(0);
      expect(await ds.getRepository(ParcelCustodyEvent).count({
        where: { parcelId: parcel.id, eventKind: 'parcel_run_received' },
      })).toBe(1);
    });

    it('cancelling a Run closes its open hub movement tenders', async () => {
      const { userId, provider, destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);

      const route = await mkRoute(provider.id);
      await addStop(userId, route.id, 0, 'Bunju', { superAgentId: destHub.id });
      await addStop(userId, route.id, 1, 'Mbagala');
      const run = await runService.createRun(userId, {
        routeId: route.id, scheduledDeparture: new Date(Date.now() + 86400000),
      });
      const loadStop = (await runService.getRunStops(run.id)).find((stop) => stop.locationLabel === 'Bunju')!;
      const tender = await assignmentService.tenderFromSuperAgent(
        mkSuperAgentRoleContext(destHub.userId, destHub.id),
        {
          parcelId: parcel.id, transportProviderId: provider.id, runId: run.id,
          loadRunStopId: loadStop.id, idempotencyKey: `cancel-run-release:${parcel.id}:${run.id}`,
        },
      );

      const cancelled = await runService.cancelRun(userId, run.id);
      expect(cancelled.status).toBe('cancelled');
      const rows = await ds.query(
        `SELECT status FROM public.parcel_movement_tender WHERE id=$1`, [tender.id],
      );
      expect(rows[0].status).toBe('cancelled');
      expect(await assignmentService.listOpenTendersForProvider(userId)).toHaveLength(0);
    });

    it('refuses Run cancellation after a parcel has been physically loaded', async () => {
      const { userId, provider } = await mkProviderWithUser();
      const { run, stops } = await mkPilotRun(userId, provider.id);
      const parcel = await mkParcel();
      const assignment = await assignmentService.createAssignment(userId, {
        runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
      });
      await assignmentService.markLoaded(mkRoleContext(userId, provider.id), assignment.id);

      await expect(runService.cancelRun(userId, run.id)).rejects.toThrow(ConflictException);
      const [persistedRun] = await ds.query(`SELECT status FROM public.transport_run WHERE id=$1`, [run.id]);
      const [persistedAssignment] = await ds.query(
        `SELECT status FROM public.parcel_run_assignment WHERE id=$1`, [assignment.id],
      );
      expect(persistedRun.status).not.toBe('cancelled');
      expect(persistedAssignment.status).toBe(ParcelRunAssignmentStatus.LOADED);
    });

    it('refuses Run cancellation after a parcel is unloaded and awaiting hub receipt', async () => {
      const { userId, provider } = await mkProviderWithUser();
      const { run, stops } = await mkPilotRun(userId, provider.id);
      const parcel = await mkParcel();
      const assignment = await assignmentService.createAssignment(userId, {
        runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
      });
      await assignmentService.markLoaded(mkRoleContext(userId, provider.id), assignment.id);
      await assignmentService.markUnloaded(mkRoleContext(userId, provider.id), assignment.id);

      await expect(runService.cancelRun(userId, run.id)).rejects.toThrow(ConflictException);
      const [persistedRun] = await ds.query(`SELECT status FROM public.transport_run WHERE id=$1`, [run.id]);
      const [persistedAssignment] = await ds.query(
        `SELECT status FROM public.parcel_run_assignment WHERE id=$1`, [assignment.id],
      );
      expect(persistedRun.status).not.toBe('cancelled');
      expect(persistedAssignment.status).toBe(ParcelRunAssignmentStatus.UNLOADED);
    });

    it('refuses a Super Agent movement tender for a closed Run', async () => {
      const { userId, provider, destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);

      const route = await mkRoute(provider.id);
      await addStop(userId, route.id, 0, 'Bunju', { superAgentId: destHub.id });
      await addStop(userId, route.id, 1, 'Mbagala');
      const run = await runService.createRun(userId, {
        routeId: route.id, scheduledDeparture: new Date(Date.now() + 86400000),
      });
      const stops = await runService.getRunStops(run.id);
      const loadStop = stops.find((stop) => stop.locationLabel === 'Bunju')!;
      await ds.query(`UPDATE public.transport_run SET status='closed' WHERE id=$1`, [run.id]);

      await expect(assignmentService.tenderFromSuperAgent(
        mkSuperAgentRoleContext(destHub.userId, destHub.id),
        {
          parcelId: parcel.id, transportProviderId: provider.id, runId: run.id,
          loadRunStopId: loadStop.id, idempotencyKey: `closed-run-release:${parcel.id}:${run.id}`,
        },
      )).rejects.toThrow(ConflictException);

      expect(await ds.query(
        `SELECT id FROM public.parcel_movement_tender WHERE "parcelId"=$1 AND "runId"=$2`,
        [parcel.id, run.id],
      )).toHaveLength(0);
    });

    it('does not replay an expired Super Agent tender as a successful release', async () => {
      const { userId, provider, destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);

      const route = await mkRoute(provider.id);
      await addStop(userId, route.id, 0, 'Bunju', { superAgentId: destHub.id });
      await addStop(userId, route.id, 1, 'Mbagala');
      const run = await runService.createRun(userId, {
        routeId: route.id, scheduledDeparture: new Date(Date.now() + 86400000),
      });
      const loadStop = (await runService.getRunStops(run.id)).find((stop) => stop.locationLabel === 'Bunju')!;
      const key = `expired-release:${parcel.id}:${run.id}`;
      await ds.query(
        `INSERT INTO public.parcel_movement_tender
          ("parcelId","transportProviderId","runId","loadRunStopId","releasingSuperAgentId","source","status",
           "issuedByUserId","issuedByRoleType","idempotencyKey","expiresAt")
         VALUES ($1,$2,$3,$4,$5,'super_agent_release','open',$6,'super_agent',$7,now()-interval '1 minute')`,
        [parcel.id,provider.id,run.id,loadStop.id,destHub.id,destHub.userId,key],
      );

      await expect(assignmentService.tenderFromSuperAgent(
        mkSuperAgentRoleContext(destHub.userId, destHub.id),
        { parcelId: parcel.id, transportProviderId: provider.id, runId: run.id, loadRunStopId: loadStop.id, idempotencyKey: key },
      )).rejects.toThrow(ConflictException);
    });

    it('confirmed receipt writes the real qualifying custody event and automatically generates the correct earning', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      const received = await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      expect(received.status).toBe(ParcelRunAssignmentStatus.RECEIVED);
      expect(received.receivedAt).not.toBeNull();

      const events = await ds.query(
        `SELECT * FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      expect(events).toHaveLength(1);
      expect(events[0].fromCustodianType).toBe('transport_provider');
      expect(events[0].toCustodianType).toBe('super_agent');
      expect(events[0].toCustodianId).toBe(destHub.id);
      expect(events[0].actorSource).toBe('account_role');

      const earning = await earningRepo.findOneOrFail({ where: { parcelId: parcel.id, superAgentId: destHub.id } });
      expect(Number(earning.amount)).toBe(500);
      expect(earning.source).toBe('parcel_run_received');
    });

    it('is idempotent -- repeating confirmReceipt never writes a second custody event or a second earning', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      const context = mkSuperAgentRoleContext(destHub.userId, destHub.id);

      const first = await assignmentService.confirmReceipt(context, assignment.id);
      const second = await assignmentService.confirmReceipt(context, assignment.id);
      expect(second.receivedAt!.getTime()).toBe(first.receivedAt!.getTime());

      const events = await ds.query(
        `SELECT count(*)::int AS n FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      expect(events[0].n).toBe(1);
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);

      // The final-destination projection is part of the same idempotency
      // contract: replay must not append a second ARRIVED_AT_HUB history row
      // or duplicate the canonical destination custody signal.
      const destinationEvents = await ds.query(
        `SELECT count(*)::int AS n FROM public.parcel_custody_event
          WHERE "parcelId"=$1 AND "eventKind"='destination_hub_received'`, [parcel.id],
      );
      const arrivalTracking = await ds.query(
        `SELECT count(*)::int AS n FROM public.parcel_tracking
          WHERE "parcelId"=$1 AND status=$2`, [parcel.id, ParcelStatus.ARRIVED_AT_HUB],
      );
      expect(destinationEvents[0].n).toBe(1);
      expect(arrivalTracking[0].n).toBe(1);
    });

    it('rejects confirming receipt before the provider has even unloaded it', async () => {
      const { userId, provider } = await mkProviderWithUser();
      const destHub = await mkSuperAgent();
      const r = await mkRoute(provider.id);
      await addStop(userId, r.id, 0, 'Kariakoo');
      await addStop(userId, r.id, 1, 'Bunju', { superAgentId: destHub.id });
      const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
      const createdStops = await runService.getRunStops(run.id);
      const parcel = await mkParcel();
      const a = await assignmentService.createAssignment(userId, {
        runId: run.id, parcelId: parcel.id,
        loadRunStopId: createdStops.find((s) => s.locationLabel === 'Kariakoo')!.id,
        unloadRunStopId: createdStops.find((s) => s.locationLabel === 'Bunju')!.id,
      });
      await assignmentService.markLoaded(mkRoleContext(userId, provider.id), a.id);
      // Never unloaded.
      await expect(assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), a.id))
        .rejects.toThrow(ConflictException);
    });

    it('rejects confirming receipt at an ordinary stop with no Super Agent to confirm', async () => {
      const { userId, provider } = await mkProviderWithUser();
      const { run, stops } = await mkPilotRun(userId, provider.id); // no stop here has a superAgentId
      const parcel = await mkParcel();
      const a = await assignmentService.createAssignment(userId, {
        runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
      });
      const context = mkRoleContext(userId, provider.id);
      await assignmentService.markLoaded(context, a.id);
      await assignmentService.markUnloaded(context, a.id);

      // There's no real Super Agent to authenticate as here -- the rejection
      // must come from "no Super Agent at this stop", proven by using the
      // PROVIDER's own (real, but wrong-role) context, which would otherwise
      // fail on authority instead and mask the actual guard being tested.
      await expect(assignmentService.confirmReceipt(context, a.id)).rejects.toThrow(BadRequestException);
    });

    it('rejects confirmation from anyone other than the receiving Super Agent\'s own operator -- including the provider themselves', async () => {
      const { destHub, provider, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      const stranger = await mkSuperAgent();

      await expect(assignmentService.confirmReceipt(mkSuperAgentRoleContext(stranger.userId, destHub.id), assignment.id))
        .rejects.toThrow(ForbiddenException);
      // The PROVIDER'S own operation of the Run is not, by itself, authority
      // to confirm on the Super Agent's behalf -- exactly the gap this gate closes.
      const providerAsUser = (await ds.getRepository(TransportProvider).findOneOrFail({ where: { id: provider.id } }));
      await expect(assignmentService.confirmReceipt(mkSuperAgentRoleContext(providerAsUser.userId, destHub.id), assignment.id))
        .rejects.toThrow(ForbiddenException);
      expect(await earningRepo.count()).toBe(0);
    });

    it('a missing rate configuration never blocks the physical receipt confirmation itself -- best-effort commission generation, but the failure is durably recorded, not silently discarded', async () => {
      // Deliberately NO rate configured.
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      const received = await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      expect(received.status).toBe(ParcelRunAssignmentStatus.RECEIVED); // succeeded regardless
      expect(await earningRepo.count()).toBe(0); // no earning, but no exception either

      // Stage 3S-C6 second correction: telemetry is supplemental (never the
      // recovery mechanism itself -- the durable obligation row, asserted
      // separately below, is what actually guarantees recovery), but it
      // should still exist here, keyed by obligationId.
      const failures = await activityEventService.findByEventType('SUPER_AGENT_HANDLING_EARNING_GENERATION_FAILED');
      expect(failures).toHaveLength(1);
      expect(failures[0].category).toBe(ActivityCategory.LOGISTICS);
      expect(failures[0].severity).toBe('error');
      expect(failures[0].visibility).toBe('admin');
      expect(failures[0].metadata).toMatchObject({ attempts: 1, reason: "No effective handling-rate configuration covers this custody event's time" });

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.FAILED_NO_RATE);
      expect((failures[0].metadata as any).obligationId).toBe(obligation.id);
    });

    // ── cross-pathway deduplication on a PROVEN physical-handoff identity (Stage 3S-C6 second correction) ──
    it('cross-pathway dedup: a DIFFERENT custody event naming the SAME concrete Run assignment (evidenceRef) never generates a second earning', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      const first = await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      expect(first.status).toBe(ParcelRunAssignmentStatus.RECEIVED);

      // A SEPARATE, independently-recorded custody event -- as if a
      // different (e.g. legacy) pathway also recorded a receipt for this
      // exact same Super Agent and parcel, naming the SAME concrete
      // assignment confirmReceipt itself just wrote (evidenceRef) -- i.e.
      // genuinely the SAME physical handoff, described twice.
      const custodyRepo = ds.getRepository(ParcelCustodyEvent);
      const duplicateEvent = await custodyRepo.save(custodyRepo.create({
        parcelId: parcel.id, eventKind: 'origin_hub_received', operationKey: `dedup-test:${assignment.id}`,
        fromCustodianType: 'transport_provider', toCustodianType: 'super_agent', toCustodianId: destHub.id,
        actorSource: 'account_role', assignmentType: null,
        evidenceRef: `parcel_run_assignment:${assignment.id}`,
      } as any));

      const secondEarning = await earningService.recordEarningForCustodyEvent(duplicateEvent.id, { userId: null });
      const onlyEarning = await earningRepo.findOneOrFail({ where: { parcelId: parcel.id, superAgentId: destHub.id } });
      expect(secondEarning.id).toBe(onlyEarning.id); // the SAME earning, not a new one
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);

      // Independent DB-level backstop.
      await expect(ds.query(
        `INSERT INTO public.super_agent_handling_earning
           ("custodyEventId","parcelId","superAgentId","physicalHandoffRef","rateConfigId",amount,currency,source)
         VALUES ($1,$2,$3,$4,$5,500,'TZS','origin_hub_received')`,
        [duplicateEvent.id, parcel.id, destHub.id, onlyEarning.physicalHandoffRef, onlyEarning.rateConfigId],
      )).rejects.toThrow();
    });

    it('a genuinely SEPARATE handling operation by the same Super Agent on the same parcel (a different concrete origin operation) earns independently, not deduplicated away', async () => {
      // The local-loop scenario the coarser (parcelId, superAgentId)-only,
      // and later custodian-type-category, constraints both used to wrongly
      // block: the SAME hub first receives a parcel from a local Agent at
      // origin (a real Collection), then later genuinely receives the SAME
      // parcel again as its Run destination (a real, DIFFERENT, Run
      // assignment) -- two real, distinct physical handling operations.
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      const custodyRepo = ds.getRepository(ParcelCustodyEvent);
      const originReceiptEvent = await custodyRepo.save(custodyRepo.create({
        parcelId: parcel.id, eventKind: 'collection_received_at_origin_hub', operationKey: `origin-loop-test:${assignment.id}`,
        fromCustodianType: 'local_agent', fromCustodianId: 77,
        toCustodianType: 'super_agent', toCustodianId: destHub.id,
        actorSource: 'account_role', assignmentType: null,
        evidenceRef: `collection:${assignment.id}`,
      } as any));
      const originEarning = await earningService.recordEarningForCustodyEvent(originReceiptEvent.id, { userId: null });

      const destReceived = await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      expect(destReceived.status).toBe(ParcelRunAssignmentStatus.RECEIVED);
      const destEarning = await earningRepo.findOneOrFail({ where: { parcelId: parcel.id, superAgentId: destHub.id, physicalHandoffRef: `parcel_run_assignment:${assignment.id}` } });

      expect(destEarning.id).not.toBe(originEarning.id); // two independent earnings, not one deduplicated
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(2);
    });

    // ── authorization applies to the idempotent retry too (Stage 3S-C6 second correction) ──
    it('rejects confirming an ALREADY-RECEIVED assignment from anyone other than the receiving Super Agent\'s own operator', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      const first = await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      expect(first.status).toBe(ParcelRunAssignmentStatus.RECEIVED);

      // The assignment is now RECEIVED -- an unrelated Super Agent must
      // still be rejected, not get a successful no-op "confirmation" merely
      // because the receipt already happened.
      const stranger = await mkSuperAgent();
      await expect(assignmentService.confirmReceipt(mkSuperAgentRoleContext(stranger.userId, destHub.id), assignment.id))
        .rejects.toThrow(ForbiddenException);
    });

    // ── transactional-outbox obligation mechanism (Stage 3S-C6 second correction) ──
    it('writes a COMPLETED obligation transactionally alongside a successful automatic earning', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);

      const earning = await earningRepo.findOneOrFail({ where: { parcelId: parcel.id, superAgentId: destHub.id } });
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: earning.custodyEventId } });
      expect(obligation.status).toBe(EarningObligationStatus.COMPLETED);
      expect(obligation.resultingEarningId).toBe(earning.id);
      expect(obligation.parcelId).toBe(parcel.id);
      expect(obligation.superAgentId).toBe(destHub.id);
    });

    it('a missing rate leaves a FAILED_NO_RATE obligation that stays durably replayable, and replaying it after a rate is configured completes the earning', async () => {
      // Deliberately NO rate configured yet.
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      const received = await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      expect(received.status).toBe(ParcelRunAssignmentStatus.RECEIVED); // the physical confirmation itself always succeeds

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.FAILED_NO_RATE);
      expect(obligation.attempts).toBe(1);
      expect(obligation.resultingEarningId).toBeNull();

      // Sweeping now still finds nothing to do -- still no rate.
      const sweep1 = await obligationService.processPending();
      expect(sweep1.completed).toBe(0);
      expect(await earningRepo.count()).toBe(0);

      // A rate is configured after the fact -- the durable obligation is
      // what makes recovery possible at all, with zero new custody writes.
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const sweep2 = await obligationService.processPending();
      expect(sweep2.completed).toBe(1);

      const resolved = await obligationRepo.findOneOrFail({ where: { id: obligation.id } });
      expect(resolved.status).toBe(EarningObligationStatus.COMPLETED);
      expect(resolved.resultingEarningId).not.toBeNull();
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);
    });

    it('a genuinely unexpected earning-generation error leaves a FAILED_ERROR obligation, durably recoverable by a later replay, independent of whether the telemetry write itself succeeds', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      // Simulate a transient/unexpected failure (not "no rate configured")
      // in the earning-generation step itself -- the ONE call confirmReceipt
      // makes right after commit.
      const spy = jest.spyOn(earningService, 'recordEarningForCustodyEvent').mockRejectedValueOnce(new Error('simulated transient failure'));
      // Also simulate the recovery-telemetry storage itself being broken --
      // proving obligation durability does NOT depend on ActivityEvent
      // succeeding at anything. A poisoned repo whose save() always throws,
      // wrapped by the SAME ActivityEventService (which already swallows
      // its own errors) -- confirmReceipt still gets a working obligation
      // service instance for this one call by temporarily substituting it.
      const brokenActivityEventService = new ActivityEventService({
        create: (x: any) => x,
        save: () => { throw new Error('activity store unavailable'); },
      } as any);
      const brokenObligationService = new SuperAgentHandlingEarningObligationService(obligationRepo, earningService, brokenActivityEventService, ds);
      const brokenAssignmentService = new ParcelRunAssignmentService(
        ds.getRepository(ParcelRunAssignment), runs, runStops, transport, ds, brokenObligationService,
      );

      const received = await brokenAssignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      expect(received.status).toBe(ParcelRunAssignmentStatus.RECEIVED); // never blocked by any of this
      spy.mockRestore();

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.FAILED_ERROR);
      expect(obligation.attempts).toBe(1);
      expect(obligation.lastError).toContain('simulated transient failure');

      // Replay via the REAL (working) obligation service -- fully recovers.
      const sweep = await obligationService.processPending();
      expect(sweep.completed).toBe(1);
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);
    });

    it('concurrent processPending() sweeps never double-claim or double-resolve the same obligation', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      // Force the obligation to stay PENDING/FAILED so processPending() has
      // something real to claim, by simulating a failure on the immediate
      // opportunistic attempt.
      const spy = jest.spyOn(earningService, 'recordEarningForCustodyEvent').mockRejectedValueOnce(new Error('simulated failure'));
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      spy.mockRestore();

      const [a, b] = await Promise.all([obligationService.processPending(), obligationService.processPending()]);
      // Both sweeps may see the SAME candidate id (candidate selection is a
      // plain read), but the per-row atomic claim inside attemptResolve()
      // means only ONE of them ever actually performs the work and
      // finalizes it -- exactly one earning is ever created, regardless of
      // how the two sweeps overlap.
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);
      expect(a.completed + b.completed).toBe(1);
      const obligation = await obligationRepo.findOneOrFail({ where: { parcelId: parcel.id, superAgentId: destHub.id } });
      expect(obligation.status).toBe(EarningObligationStatus.COMPLETED); // never left corrupted by the loser
    });

    // ── Stage 3S-C6 third correction: claim/finalize ownership is race-safe ──
    it('two concurrent attemptResolve() calls for the SAME obligation never both perform the work', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      const spy = jest.spyOn(earningService, 'recordEarningForCustodyEvent').mockRejectedValueOnce(new Error('simulated failure'));
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      spy.mockRestore();

      const earning = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: earning[0].id } });

      await Promise.all([
        obligationService.attemptResolve(obligation.id, { userId: null }),
        obligationService.attemptResolve(obligation.id, { userId: null }),
      ]);

      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);
      const resolved = await obligationRepo.findOneOrFail({ where: { id: obligation.id } });
      expect(resolved.status).toBe(EarningObligationStatus.COMPLETED);
    });

    it('a late/stale finalize can never overwrite an already-completed obligation (compare-and-set)', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      // Force the FIRST attemptResolve (confirmReceipt's own immediate call)
      // to fail, leaving the obligation claimable again.
      const firstAttemptSpy = jest.spyOn(earningService, 'recordEarningForCustodyEvent').mockRejectedValueOnce(new Error('simulated failure'));
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      firstAttemptSpy.mockRestore();

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.FAILED_ERROR);

      // A real, independent earning to stand in as "the real winner's own
      // result" -- the FK on resultingEarningId requires a genuine row.
      const unrelatedHub = await mkSuperAgent();
      const unrelatedEvent = await ds.getRepository(ParcelCustodyEvent).save(ds.getRepository(ParcelCustodyEvent).create({
        parcelId: parcel.id, eventKind: 'origin_hub_received', operationKey: `stale-finalize-winner:${obligation.id}`,
        toCustodianType: 'super_agent', toCustodianId: unrelatedHub.id, actorSource: 'account_role', assignmentType: null,
      } as any));
      const winnerEarning = await earningService.recordEarningForCustodyEvent(unrelatedEvent.id, { userId: null });

      // Now simulate a SECOND, stale/delayed attempt: it successfully CLAIMS
      // the obligation (flips it to 'processing'), but while its own
      // earning-generation call is "in flight", a DIFFERENT, faster
      // concurrent attempt (modelled directly here) completes the SAME
      // obligation first. When the stale attempt's own call finally
      // resolves (here: fails), its finalize() must NOT be allowed to
      // overwrite the real winner's COMPLETED status.
      const staleAttemptSpy = jest.spyOn(earningService, 'recordEarningForCustodyEvent').mockImplementationOnce(async () => {
        // The "faster concurrent winner" completes the obligation WHILE this
        // (stale) attempt's own earning call is still pending.
        await ds.query(
          `UPDATE public.super_agent_handling_earning_obligation SET status = 'completed', "resultingEarningId" = $2 WHERE id = $1`,
          [obligation.id, winnerEarning.id],
        );
        throw new Error('stale attempt fails after the real winner already completed it');
      });
      await obligationService.attemptResolve(obligation.id, { userId: null });
      staleAttemptSpy.mockRestore();

      const reread = await obligationRepo.findOneOrFail({ where: { id: obligation.id } });
      expect(reread.status).toBe(EarningObligationStatus.COMPLETED); // untouched by the stale attempt's own finalize
      expect(reread.resultingEarningId).toBe(winnerEarning.id); // the real winner's write survives
    });

    it('an already-COMPLETED obligation is never reclaimed by a later explicit attemptResolve() or processPending() call', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.COMPLETED);
      const originalResultingEarningId = obligation.resultingEarningId;

      const spy = jest.spyOn(earningService, 'recordEarningForCustodyEvent');
      await obligationService.attemptResolve(obligation.id, { userId: null });
      await obligationService.processPending();
      expect(spy).not.toHaveBeenCalled(); // a COMPLETED obligation is never re-attempted at all
      spy.mockRestore();

      const reread = await obligationRepo.findOneOrFail({ where: { id: obligation.id } });
      expect(reread.status).toBe(EarningObligationStatus.COMPLETED);
      expect(reread.resultingEarningId).toBe(originalResultingEarningId);
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);
    });

    it('a permanent no-rate condition stays FAILED_NO_RATE and retryable indefinitely across repeated sweeps, never fabricating an earning', async () => {
      // Still deliberately NO rate configured.
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);

      await obligationService.processPending();
      await obligationService.processPending();
      const after = await obligationService.processPending();
      expect(after.completed).toBe(0);
      expect(await earningRepo.count()).toBe(0);

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.FAILED_NO_RATE); // never escalated to FAILED_PERMANENT
      expect(obligation.attempts).toBeGreaterThanOrEqual(3);
    });

    it('a persistently failing (non-rate) obligation escalates to FAILED_PERMANENT after repeated attempts and stops being auto-reclaimed', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      const spy = jest.spyOn(earningService, 'recordEarningForCustodyEvent').mockRejectedValue(new Error('persistent simulated failure'));
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      // 4 more sweeps -- 5 total attempts, crossing MAX_ERROR_ATTEMPTS.
      for (let i = 0; i < 4; i++) await obligationService.processPending();
      spy.mockRestore();

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.FAILED_PERMANENT);
      expect(obligation.attempts).toBeGreaterThanOrEqual(5);

      // No longer auto-reclaimed even though a real rate now exists.
      const sweep = await obligationService.processPending();
      expect(sweep.attempted).toBe(0);
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(0);
    });

    // ── Stage 3S-C6 third correction: hold BEFORE crediting, never after ────
    it('an ambiguous (no-evidenceRef) receipt with a prior earning for the SAME pair is HELD -- never automatically credited a second time', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const hub = await mkSuperAgent();
      const parcel = await mkParcel();
      const custodyRepo = ds.getRepository(ParcelCustodyEvent);

      // A FIRST qualifying receipt for this hub/parcel with no evidenceRef
      // of its own (a plain, non-Run-based receipt) -- earns normally,
      // nothing yet to be ambiguous WITH.
      const firstEvent = await custodyRepo.save(custodyRepo.create({
        parcelId: parcel.id, eventKind: 'origin_hub_received', operationKey: `ambiguity-test-first:${parcel.id}`,
        toCustodianType: 'super_agent', toCustodianId: hub.id, actorSource: 'account_role', assignmentType: null,
      } as any));
      const firstEarning = await earningService.recordEarningForCustodyEvent(firstEvent.id, { userId: null });

      // A SECOND qualifying receipt for the SAME pair, also with no
      // evidenceRef -- driven through the obligation flow directly (this
      // models an older/legacy-shaped custody write, same as the real
      // obligation table would hold any such event regardless of which
      // call site created it).
      const secondEvent = await custodyRepo.save(custodyRepo.create({
        parcelId: parcel.id, eventKind: 'origin_hub_received', operationKey: `ambiguity-test-second:${parcel.id}`,
        toCustodianType: 'super_agent', toCustodianId: hub.id, actorSource: 'account_role', assignmentType: null,
      } as any));
      const obligation = await obligationRepo.save(obligationRepo.create({
        custodyEventId: secondEvent.id, parcelId: parcel.id, superAgentId: hub.id,
        status: EarningObligationStatus.PENDING,
      }));

      await obligationService.attemptResolve(obligation.id, { userId: null });
      const held = await obligationRepo.findOneOrFail({ where: { id: obligation.id } });
      expect(held.status).toBe(EarningObligationStatus.HELD_AMBIGUOUS_IDENTITY);
      expect(held.resultingEarningId).toBeNull();

      // NO second earning was ever created.
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: hub.id } })).toBe(1);

      // A further automatic sweep leaves it alone -- requires a human decision.
      await expect(obligationService.processPending()).resolves.toMatchObject({ attempted: 0 });

      // A human resolves it: this really was the SAME physical handoff as
      // the first earning.
      const resolved = await obligationService.resolveAmbiguousHold(
        obligation.id, { duplicateOfEarningId: firstEarning.id }, { userId: null },
      );
      expect(resolved.status).toBe(EarningObligationStatus.COMPLETED);
      expect(resolved.resultingEarningId).toBe(firstEarning.id);
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: hub.id } })).toBe(1); // still just one
    });

    it('resolveAmbiguousHold can also authorize a genuinely independent earning for a held obligation', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const hub = await mkSuperAgent();
      const parcel = await mkParcel();
      const custodyRepo = ds.getRepository(ParcelCustodyEvent);
      const firstEvent = await custodyRepo.save(custodyRepo.create({
        parcelId: parcel.id, eventKind: 'origin_hub_received', operationKey: `ambiguity-test-indep-first:${parcel.id}`,
        toCustodianType: 'super_agent', toCustodianId: hub.id, actorSource: 'account_role', assignmentType: null,
      } as any));
      await earningService.recordEarningForCustodyEvent(firstEvent.id, { userId: null });

      const secondEvent = await custodyRepo.save(custodyRepo.create({
        parcelId: parcel.id, eventKind: 'origin_hub_received', operationKey: `ambiguity-test-indep-second:${parcel.id}`,
        toCustodianType: 'super_agent', toCustodianId: hub.id, actorSource: 'account_role', assignmentType: null,
      } as any));
      await expect(earningService.recordEarningForCustodyEvent(secondEvent.id, { userId: null }))
        .rejects.toThrow();

      // Manually drive it through the obligation flow for this test, since
      // this custody event wasn't created via confirmReceipt.
      const obligation = await obligationRepo.save(obligationRepo.create({
        custodyEventId: secondEvent.id, parcelId: parcel.id, superAgentId: hub.id,
        status: EarningObligationStatus.HELD_AMBIGUOUS_IDENTITY,
      }));

      const resolved = await obligationService.resolveAmbiguousHold(
        obligation.id, { authorizeIndependentEarning: true }, { userId: null },
      );
      expect(resolved.status).toBe(EarningObligationStatus.COMPLETED);
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: hub.id } })).toBe(2); // genuinely two now
    });

    it('forceReplay() revives a FAILED_PERMANENT obligation that automatic sweeps no longer touch', async () => {
      await rateService.configureRate({ commissionType: 'handling', amount: 500, effectiveFrom: new Date(Date.now() - 1000), createdByUserId: null });
      const { destHub, parcel, assignment } = await mkUnloadedAssignmentAtSuperAgentStop();

      const spy = jest.spyOn(earningService, 'recordEarningForCustodyEvent').mockRejectedValue(new Error('persistent simulated failure'));
      await assignmentService.confirmReceipt(mkSuperAgentRoleContext(destHub.userId, destHub.id), assignment.id);
      for (let i = 0; i < 4; i++) await obligationService.processPending();
      spy.mockRestore();

      const custody = await ds.query(
        `SELECT id FROM public.parcel_custody_event WHERE "parcelId" = $1 AND "eventKind" = 'parcel_run_received'`, [parcel.id]);
      const obligation = await obligationRepo.findOneOrFail({ where: { custodyEventId: custody[0].id } });
      expect(obligation.status).toBe(EarningObligationStatus.FAILED_PERMANENT);

      // An ordinary sweep still ignores it.
      await expect(obligationService.processPending()).resolves.toMatchObject({ attempted: 0 });

      // Explicit authorized replay succeeds now that the underlying error is gone.
      await obligationService.forceReplay(obligation.id, { userId: null });
      const replayed = await obligationRepo.findOneOrFail({ where: { id: obligation.id } });
      expect(replayed.status).toBe(EarningObligationStatus.COMPLETED);
      expect(await earningRepo.count({ where: { parcelId: parcel.id, superAgentId: destHub.id } })).toBe(1);
    });
  });

  // ── shared lock ordering / full-history blocking scan (Stage 3S-C6 second correction) ──
  describe('concurrency and legacy-data safety for the parcel assignment guard', () => {
    it('an OLDER still-unconfirmed hub UNLOADED row is never hidden by a NEWER, terminal row (legacy/inconsistent data)', async () => {
      const { userId, provider } = await mkProviderWithUser();
      const destHub = await mkSuperAgent();
      const r = await mkRoute(provider.id);
      await addStop(userId, r.id, 0, 'Kariakoo');
      await addStop(userId, r.id, 1, 'Bunju', { superAgentId: destHub.id });
      const run = await runService.createRun(userId, { routeId: r.id, scheduledDeparture: new Date(Date.now() + 86400000) });
      const stops = await runService.getRunStops(run.id);
      const loadStop = stops.find((s) => s.locationLabel === 'Kariakoo')!;
      const unloadStop = stops.find((s) => s.locationLabel === 'Bunju')!;
      const parcel = await mkParcel();

      // The OLDER row: genuinely unloaded at the hub, never confirmed --
      // created through the real service so it's a real blocking row.
      const older = await assignmentService.createAssignment(userId, {
        runId: run.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
      });
      const context = mkRoleContext(userId, provider.id);
      await assignmentService.markLoaded(context, older.id);
      await assignmentService.markUnloaded(context, older.id);

      // A NEWER row for the SAME parcel, inserted directly (bypassing the
      // service's own guard entirely) with a higher id and a TERMINAL
      // status -- simulating data whose shape predates this guard, or a
      // direct/administrative correction. If the blocking scan only ever
      // looked at the latest row, this would wrongly hide `older`.
      const assignmentRepo = ds.getRepository(ParcelRunAssignment);
      const newer = await assignmentRepo.save(assignmentRepo.create({
        runId: run.id, parcelId: parcel.id, loadRunStopId: loadStop.id, unloadRunStopId: unloadStop.id,
        status: ParcelRunAssignmentStatus.CANCELLED, createdByUserId: userId,
      } as any));
      expect(newer.id).toBeGreaterThan(older.id);

      const active = await assignmentService.getActiveAssignmentForParcel(parcel.id);
      expect(active?.id).toBe(older.id); // the OLDER, still-blocking row -- not hidden

      const r2 = await mkRoute(provider.id);
      await addStop(userId, r2.id, 0, 'Bunju');
      await addStop(userId, r2.id, 1, 'Ubungo');
      const run2 = await runService.createRun(userId, { routeId: r2.id, scheduledDeparture: new Date(Date.now() + 172800000) });
      const stops2 = await runService.getRunStops(run2.id);
      await expect(assignmentService.createAssignment(userId, {
        runId: run2.id, parcelId: parcel.id,
        loadRunStopId: stops2.find((s) => s.locationLabel === 'Bunju')!.id,
        unloadRunStopId: stops2.find((s) => s.locationLabel === 'Ubungo')!.id,
      })).rejects.toThrow(ConflictException);
    });

    it('two concurrent createAssignment calls for the SAME parcel never both succeed -- the Parcel-row lock fully serializes them', async () => {
      const { userId, provider } = await mkProviderWithUser();
      const { run: runA, stops: stopsA } = await mkPilotRun(userId, provider.id);
      const r2 = await mkRoute(provider.id);
      await addStop(userId, r2.id, 0, 'Kariakoo');
      await addStop(userId, r2.id, 1, 'Bunju');
      const runB = await runService.createRun(userId, { routeId: r2.id, scheduledDeparture: new Date(Date.now() + 172800000) });
      const stopsB = await runService.getRunStops(runB.id);
      const parcel = await mkParcel();

      const results = await Promise.allSettled([
        assignmentService.createAssignment(userId, {
          runId: runA.id, parcelId: parcel.id, loadRunStopId: stopsA.mbagala.id, unloadRunStopId: stopsA.bunju.id,
        }),
        assignmentService.createAssignment(userId, {
          runId: runB.id, parcelId: parcel.id,
          loadRunStopId: stopsB.find((s) => s.locationLabel === 'Kariakoo')!.id,
          unloadRunStopId: stopsB.find((s) => s.locationLabel === 'Bunju')!.id,
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1); // exactly one wins
      expect(rejected).toHaveLength(1); // the other is a real conflict, not a silent double-booking
      const rows = await ds.query(`SELECT count(*)::int AS n FROM public.parcel_run_assignment WHERE "parcelId" = $1`, [parcel.id]);
      expect(rows[0].n).toBe(1); // only ONE assignment row ever exists for this parcel
    });
  });

  it('markLoaded rolls back custody, tracking and assignment status together when tracking projection fails', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const assignment = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });
    await ds.query(`CREATE OR REPLACE FUNCTION public.test_reject_parcel_tracking_insert() RETURNS trigger AS $
      BEGIN RAISE EXCEPTION 'simulated parcel tracking failure'; END; $ LANGUAGE plpgsql`);
    await ds.query(`CREATE TRIGGER test_reject_parcel_tracking_insert BEFORE INSERT ON public.parcel_tracking
      FOR EACH ROW EXECUTE FUNCTION public.test_reject_parcel_tracking_insert()`);
    try {
      await expect(assignmentService.markLoaded(mkRoleContext(userId, provider.id), assignment.id)).rejects.toThrow('simulated parcel tracking failure');
    } finally {
      await ds.query(`DROP TRIGGER IF EXISTS test_reject_parcel_tracking_insert ON public.parcel_tracking`);
      await ds.query(`DROP FUNCTION IF EXISTS public.test_reject_parcel_tracking_insert()`);
    }
    const unchanged = await ds.getRepository(ParcelRunAssignment).findOneOrFail({ where: { id: assignment.id } });
    expect(unchanged.status).toBe(ParcelRunAssignmentStatus.SCHEDULED);
    expect(unchanged.loadedAt).toBeNull();
    expect(await ds.getRepository(ParcelCustodyEvent).count({ where: { parcelId: parcel.id, eventKind: 'parcel_run_loaded' } })).toBe(0);
    expect((await ds.query(`SELECT count(*)::int AS n FROM public.parcel_tracking WHERE "parcelId"=$1`, [parcel.id]))[0].n).toBe(0);
  });
  it('repeated markLoaded/markUnloaded calls never create a second custody event for the same operation', async () => {
    const { userId, provider } = await mkProviderWithUser();
    const { run, stops } = await mkPilotRun(userId, provider.id);
    const parcel = await mkParcel();
    const a = await assignmentService.createAssignment(userId, {
      runId: run.id, parcelId: parcel.id, loadRunStopId: stops.mbagala.id, unloadRunStopId: stops.bunju.id,
    });
    const context = mkRoleContext(userId, provider.id);

    await assignmentService.markLoaded(context, a.id);
    await assignmentService.markLoaded(context, a.id); // idempotent retry
    await assignmentService.markUnloaded(context, a.id);
    await assignmentService.markUnloaded(context, a.id); // idempotent retry

    const loaded = await ds.query(`SELECT count(*)::int AS n FROM public.parcel_custody_event WHERE "eventKind" = 'parcel_run_loaded'`);
    const unloaded = await ds.query(`SELECT count(*)::int AS n FROM public.parcel_custody_event WHERE "eventKind" = 'parcel_run_unloaded'`);
    expect(loaded[0].n).toBe(1);
    expect(unloaded[0].n).toBe(1);

    // Independent DB-level backstop: even a direct attempt to insert a
    // second row under the SAME (parcelId, operationKey) is rejected by
    // UQ_parcel_custody_operation itself, not merely by the service's own
    // short-circuit.
    await expect(ds.query(
      `INSERT INTO public.parcel_custody_event ("parcelId","eventKind","operationKey","actorSource")
       VALUES ($1,'parcel_run_loaded',$2,'system')`,
      [parcel.id, `parcel-run-loaded:${a.id}`],
    )).rejects.toThrow();
  });
});
