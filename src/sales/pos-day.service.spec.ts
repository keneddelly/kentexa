import { PosDayService } from './pos-day.service';
import { saleCashForShift, sumByMethod } from './pos-day';

describe('PosDayService historical cost reporting', () => {
  function harness(itemCount: number, knownCostCount: number, profit: number) {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.sale s') && sql.includes('COALESCE(s."soldAt"')) {
        return [{ id: 11, total: 100, paymentMethod: 'cash', amountPaid: 100, changeDue: 0, balanceDue: 0 }];
      }
      if (sql.includes('COUNT(*) FILTER (WHERE i."costPriceSnapshot" IS NOT NULL)')) {
        return [{ itemCount, knownCostCount, profit }];
      }
      if (sql.includes('GROUP BY i."productName"')) return [];
      if (sql.includes('FROM public.sale s LEFT JOIN public."user"')) return [];
      if (sql.includes("to_regclass('public.pos_shift')")) return [{ ok: false }];
      return [];
    });
    return { service: new PosDayService({ query } as any), query };
  }

  it('reports later customer debt collections by tender while keeping the remaining debt visible', () => {
    const sale = {
      total: 500, paymentMethod: 'mpesa', amountPaid: 320, changeDue: 0, balanceDue: 180,
      payments: [
        { method: 'mpesa', amount: 200, reference: 'MPESA-1' },
        { method: 'cash', amount: 120, reference: null, kind: 'balance_collection' },
      ],
    };
    expect(sumByMethod([sale])).toEqual({ mpesa: 200, cash: 120, deni: 180 });
    expect(saleCashForShift(sale)).toBe(0);
  });

  it('keeps cash from a voided sale in the drawer snapshot until a refund is recorded as an expense', async () => {
    const query = jest.fn(async () => []);
    const service: any = new PosDayService({ query } as any);
    const salesOf = jest.fn(async (_seller: number, _scope: any, _extra: string, _params: any[], includeVoided: boolean) => {
      expect(includeVoided).toBe(true);
      return [{
        id: 9, total: 100, paymentMethod: 'cash', amountPaid: 100,
        changeDue: 0, balanceDue: 0, payments: [{ method: 'cash', amount: 100 }],
      }];
    });
    service.salesOf = salesOf;
    service.cashierCol = jest.fn(async () => 's."createdByUserId"');
    service.stock = { shiftCash: jest.fn(async () => ({ debtIn: 0, supplierOut: 0 })) };
    await service.shiftParts(1, 7, { id: 4, openedAt: new Date('2026-12-26T07:00:00Z') });
    expect(salesOf).toHaveBeenCalledWith(
      1, undefined, expect.stringContaining('createdByUserId'),
      [7, expect.any(Date)], true,
    );
  });

  it('counts balance collection cash once through the debt ledger, not twice through sale cash', () => {
    const sale = {
      total: 100, paymentMethod: 'cash', amountPaid: 100, changeDue: 0, balanceDue: 0,
      payments: [
        { method: 'cash', amount: 40 },
        { method: 'cash', amount: 60, kind: 'balance_collection' },
      ],
    };
    expect(saleCashForShift(sale)).toBe(40);
  });

  it('does not fall back to cumulative amountPaid when every recorded tender is a debt collection', () => {
    const sale = {
      total: 100, paymentMethod: 'cash', amountPaid: 100, changeDue: 0, balanceDue: 0,
      payments: [{ method: 'cash', amount: 100, kind: 'balance_collection' }],
    };
    expect(saleCashForShift(sale)).toBe(0);
  });

  it('serializes expenses with shift close and rejects expenses after a closed shift', async () => {
    const managerQuery = jest.fn(async (sql: string) => {
      if (sql.includes('SELECT sh.id FROM public.pos_shift')) return [];
      if (sql.includes('SELECT sh.status FROM public.pos_shift')) return [{ status: 'closed' }];
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosDayService(db as any);
    await expect(service.addExpense(1, 7, {
      amount: 500, reason: 'Tea expense', paidFrom: 'cash',
    })).rejects.toThrow(/shift is closed/i);
    expect(managerQuery.mock.calls[0][0]).toContain('pg_advisory_xact_lock');
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO public.pos_expense'))).toBe(false);
  });

  it('replays a POS expense after a lost response without charging the drawer twice', async () => {
    let storedExpense: any = null;
    const managerQuery = jest.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('FROM public.pos_expense') && sql.includes('"operationKey"')) {
        return storedExpense ? [storedExpense] : [];
      }
      if (sql.includes('SELECT sh.id FROM public.pos_shift')) return [{ id: 3 }];
      if (sql.includes('INSERT INTO public.pos_expense')) {
        storedExpense = {
          id: 41, amount: params[3], reason: params[4], paidFrom: params[5],
          createdAt: new Date('2026-12-26T10:00:00Z'), payloadHash: params[8],
        };
        return [storedExpense];
      }
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosDayService(db as any);
    const body = {
      operationKey: '123e4567-e89b-42d3-a456-426614174000',
      amount: 500, reason: 'Tea expense', paidFrom: 'cash',
    };

    const first = await service.addExpense(1, 7, body);
    const replay = await service.addExpense(1, 7, body);
    await expect(service.addExpense(1, 7, { ...body, amount: 700 }))
      .rejects.toThrow(/different payload/);

    expect(first).toMatchObject({ id: 41, amount: 500, idempotentReplay: false });
    expect(replay).toMatchObject({ id: 41, amount: 500, idempotentReplay: true });
    expect(managerQuery.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO public.pos_expense'))).toHaveLength(1);
  });

  it('rejects fractional TZS values instead of silently rounding drawer amounts', async () => {
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(),
    };
    const service = new PosDayService(db as any);
    await expect(service.openShift(1, 7, 100.5)).rejects.toThrow(/Andika kiasi sahihi/);
    await expect(service.addExpense(1, 7, {
      amount: 10.5, reason: 'Tea expense', paidFrom: 'cash',
    })).rejects.toThrow(/Andika kiasi sahihi/);
    await expect(service.closeShift(1, 7, { countedCash: 100.5 })).rejects.toThrow(/Andika kiasi sahihi/);
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('reports profit only when every sold item has an immutable cost snapshot', async () => {
    const complete = harness(2, 2, 4200);
    await expect(complete.service.today(1, 7)).resolves.toMatchObject({ profit: 4200 });
    const profitSql = complete.query.mock.calls.find(([sql]) => String(sql).includes('item_cost'))?.[0] as string;
    expect(profitSql).toContain('GREATEST(s."discountAmount" - ic."lineDiscount", 0)');

    const legacy = harness(2, 1, 2100);
    await expect(legacy.service.today(1, 7)).resolves.toMatchObject({ profit: null });
  });
});
