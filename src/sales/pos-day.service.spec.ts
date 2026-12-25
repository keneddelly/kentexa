import { PosDayService } from './pos-day.service';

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

  it('reports profit only when every sold item has an immutable cost snapshot', async () => {
    const complete = harness(2, 2, 4200);
    await expect(complete.service.today(1, 7)).resolves.toMatchObject({ profit: 4200 });
    const profitSql = complete.query.mock.calls.find(([sql]) => String(sql).includes('item_cost'))?.[0] as string;
    expect(profitSql).toContain('GREATEST(s."discountAmount" - ic."lineDiscount", 0)');

    const legacy = harness(2, 1, 2100);
    await expect(legacy.service.today(1, 7)).resolves.toMatchObject({ profit: null });
  });
});
