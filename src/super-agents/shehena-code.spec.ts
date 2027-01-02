import { SHEHENA_CODE_MESSAGES, ShehenaCodeService, newShehenaCode, sameShehenaCode } from './shehena-code.service';

// Owner approved 2026-11-02 (sketch "Hand-over Codes"): one code per dispatched shehena
// closes office -> transport and transport -> receiving office.
function make(bulk: any, extra: { carrier?: any; parcels?: string[] } = {}) {
  const calls: { sql: string; params: any[] }[] = [];
  const query = jest.fn(async (sql: string, params: any[] = []) => {
    calls.push({ sql, params });
    if (sql.includes('information_schema.columns')) return [{ ok: 1 }];
    if (sql.includes('FROM public.bulk_shipment WHERE id = $1')) return bulk ? [{ ...bulk }] : [];
    if (sql.includes('FROM public.transport_provider')) return extra.carrier ? [extra.carrier] : [];
    if (sql.includes('SET "transportConfirmedAt"')) return [{ transportConfirmedAt: '2026-11-02T18:00:00Z' }];
    if (sql.includes('FROM public.parcel')) return (extra.parcels || []).map((t) => ({ trackingNumber: t, status: 'dispatched' }));
    if (sql.includes('RETURNING "handoverCode"')) return [{ handoverCode: bulk?.handoverCode ?? params[1] }];
    return [];
  });
  const db = {
    query,
    transaction: jest.fn(async (work: any) => work({
      query: jest.fn(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FOR UPDATE')) return bulk ? [{
          id: bulk.id, status: bulk.status, transportProviderId: bulk.transportProviderId,
          handoverCode: bulk.handoverCode, codeAttempts: bulk.codeAttempts,
          transportConfirmedAt: bulk.transportConfirmedAt,
        }] : [];
        if (sql.includes('FROM public.transport_provider')) return extra.carrier ? [extra.carrier] : [];
        if (sql.includes('FROM public.parcel WHERE "bulkShipmentId"')) {
          return (extra.parcels || ['KTX-1']).map((trackingNumber, index) => ({
            id: index + 1, trackingNumber, status: 'dispatched', superAgentId: 1,
          }));
        }
        if (sql.includes('INSERT INTO public.parcel_custody_event')) return [{ id: 501 }];
        if (sql.includes('SET "codeAttempts" = $2')) { bulk.codeAttempts = params[1]; return []; }
        if (sql.includes('SET "transportConfirmedAt" = now()')) return [{ transportConfirmedAt: '2026-11-02T18:00:00Z' }];
        return [];
      }),
    })),
  };
  return { svc: new ShehenaCodeService(db as any), calls, bulk };
}

const base = { id: 9, status: 'dispatched', superAgentId: 1, lastMileSuperAgentId: 2, transportProviderId: 5, handoverCode: '482913', codeAttempts: 0, transportConfirmedAt: null };

describe('shehena hand-over code', () => {
  it('a 6-digit code; spaces typed are ignored; anything else does not match', () => {
    for (let i = 0; i < 20; i++) expect(newShehenaCode()).toMatch(/^\d{6}$/);
    expect(sameShehenaCode('482913', '482 913')).toBe(true);
    expect(sameShehenaCode('482913', '482914')).toBe(false);
    expect(sameShehenaCode(null, '482913')).toBe(false);
    expect(sameShehenaCode('482913', 482913 as any)).toBe(false);
  });

  it('dispatch keeps an existing code (never a second one)', async () => {
    const { svc } = make({ ...base });
    expect(await svc.issue(9)).toBe('482913');
  });

  it('receiving office: the right code receives every parcel still on the way', async () => {
    const { svc } = make({ ...base }, { parcels: ['KTX-1', 'KTX-2'] });
    expect(await svc.checkReceive(2, 9, { code: '482913' })).toEqual({ withCode: true, reason: null, trackingNumbers: ['KTX-1', 'KTX-2'], skippedTrackingNumbers: [] });
  });

  it('rejects an empty shehena instead of allowing a false arrival', async () => {
    const { svc } = make({ ...base }, { parcels: [] });
    await expect(svc.checkReceive(2, 9, { code: '482913' }))
      .rejects.toThrow('Shehena haina vifurushi vya kupokea.');
  });

  it('a wrong code counts; the fifth stops code entry but a reason still works', async () => {
    const h = make({ ...base, codeAttempts: 3 }, { parcels: ['KTX-1'] });
    await expect(h.svc.checkReceive(2, 9, { code: '111111' })).rejects.toThrow(SHEHENA_CODE_MESSAGES.wrong);
    await expect(h.svc.checkReceive(2, 9, { code: '111111' })).rejects.toThrow(SHEHENA_CODE_MESSAGES.locked);
    await expect(h.svc.checkReceive(2, 9, { code: '482913' })).rejects.toThrow(SHEHENA_CODE_MESSAGES.locked);
    await expect(h.svc.checkReceive(2, 9, { reason: 'ok' })).rejects.toThrow(SHEHENA_CODE_MESSAGES.reasonShort);
    expect(await h.svc.checkReceive(2, 9, { reason: 'Lebo imepotea njiani' }))
      .toEqual({ withCode: false, reason: 'Lebo imepotea njiani', trackingNumbers: ['KTX-1'], skippedTrackingNumbers: [] });
  });

  it('only the office it was sent to, only while on the way, and a code or a reason is needed', async () => {
    await expect(make({ ...base }).svc.checkReceive(3, 9, { code: '482913' })).rejects.toThrow(SHEHENA_CODE_MESSAGES.notYours);
    await expect(make({ ...base, status: 'arrived' }).svc.checkReceive(2, 9, { code: '482913' })).rejects.toThrow(SHEHENA_CODE_MESSAGES.notOnTheWay);
    await expect(make({ ...base }).svc.checkReceive(2, 9, {})).rejects.toThrow(SHEHENA_CODE_MESSAGES.needCodeOrReason);
    await expect(make(null).svc.checkReceive(2, 9, { code: '482913' })).rejects.toThrow(SHEHENA_CODE_MESSAGES.missing);
  });

  it('marks a shehena arrived only when every parcel is already received', async () => {
    const query = jest.fn().mockResolvedValue([{ id: 9 }]);
    const svc = new ShehenaCodeService({ query } as any);
    await expect(svc.markArrived(9, null)).resolves.toBeUndefined();
    expect(query).toHaveBeenCalledWith(expect.stringContaining("p.status::text <> 'awaiting_buyer'"), [9, null]);
    expect(query.mock.calls[0][0]).toContain('NOT EXISTS');
  });

  it('refuses to complete a shehena when the final database check finds an unreceived parcel', async () => {
    const query = jest.fn().mockResolvedValue([]);
    const svc = new ShehenaCodeService({ query } as any);
    await expect(svc.markArrived(9, 'lebo limepotea'))
      .rejects.toThrow('Shehena bado ina vifurushi ambavyo havijathibitishwa kupokelewa.');
  });

  it('transporter: only the one it was loaded onto confirms, with the code, once', async () => {
    await expect(make({ ...base }).svc.transporterConfirm(70, 9, '482913')).rejects.toThrow(SHEHENA_CODE_MESSAGES.notCarrier);
    const ok = make({ ...base }, { carrier: { id: 5, name: 'Kilimanjaro Cargo' } });
    await expect(ok.svc.transporterConfirm(70, 9, '000000')).rejects.toThrow(SHEHENA_CODE_MESSAGES.wrong);
    expect(await ok.svc.transporterConfirm(70, 9, '482913'))
      .toEqual({ id: 9, confirmedAt: '2026-11-02T18:00:00Z', carrierName: 'Kilimanjaro Cargo', replay: false });
    expect(ok.calls.filter((call) => call.sql.includes('INSERT INTO public.parcel_custody_event'))).toHaveLength(1);
    expect(ok.calls.find((call) => call.sql.includes('INSERT INTO public.parcel_custody_event'))?.params)
      .toEqual([1, 'shehena-transporter-collected:9:5', 1, 5, 70, 'shehena:9']);
    const again = make({ ...base, transportConfirmedAt: '2026-11-02T17:00:00Z' }, { carrier: { id: 5, name: 'Kilimanjaro Cargo' } });
    expect((await again.svc.transporterConfirm(70, 9, 'anything')).replay).toBe(true);
  });
});
