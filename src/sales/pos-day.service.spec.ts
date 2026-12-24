import { DataSource } from 'typeorm';
import { PosDayService } from './pos-day.service';

describe('PosDayService — sale-time profit coverage', () => {
  const sales = [{ id: 11, total: 30_000, paymentMethod: 'cash', amountPaid: 30_000,
    changeDue: 0, balanceDue: 0, payments: null }];

  function harness(items: Array<{ lineTotal: number; quantity: number; unitCostSnapshot: number | null }>) {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.sale s') && sql.includes('SELECT s.id')) return sales;
      if (sql.includes('SUM(i."lineTotal"')) {
        const known = items.filter((i) => i.unitCostSnapshot != null);
        return [{ profit: items.reduce((sum, i) => sum + i.lineTotal - (i.unitCostSnapshot ?? 0) * i.quantity, 0),
          known: known.length, total: items.length }];
      }
      if (sql.includes('GROUP BY i."productName"')) return [{ name: ' bidhaa', qty: 2 }];
      if (sql.includes('GROUP BY 1, 2')) return [];
      if (sql.includes("to_regclass('public.pos_shift')")) return [{ ok: false }];
      if (sql.includes('FROM public.pos_expense')) return [];
      throw new Error('Unexpected SQL in PosDayService test: ' + sql);
    });
    const service = new PosDayService({ query } as unknown as DataSource);
    return { service, query };
  }

  it('calculates profit from the cost snapshot saved on each sale item', async () => {
    const { service } = harness([
      { lineTotal: 20_000, quantity: 2, unitCostSnapshot: 5_000 },
      { lineTotal: 10_000, quantity: 1, unitCostSnapshot: 4_000 },
    ]);

    const report = await service.today(1, 9);

    expect(report.profit).toBe(16_000);
    expect(report.profitCoverage).toEqual({ knownItems: 2, totalItems: 2, complete: true });
  });

  it('returns null profit when any historical item has no cost snapshot', async () => {
    const { service } = harness([
      { lineTotal: 20_000, quantity: 2, unitCostSnapshot: 5_000 },
      { lineTotal: 10_000, quantity: 1, unitCostSnapshot: null },
    ]);

    const report = await service.today(1, 9);

    expect(report.profit).toBeNull();
    expect(report.profitCoverage).toEqual({ knownItems: 1, totalItems: 2, complete: false });
  });

  it('does not invent profit when no sale items are returned', async () => {
    const { service } = harness([]);

    const report = await service.today(1, 9);

    expect(report.profit).toBeNull();
    expect(report.profitCoverage).toEqual({ knownItems: 0, totalItems: 0, complete: true });
  });
});
