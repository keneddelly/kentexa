import { AddDurableCheckoutRequests1800004000000 } from './1800004000000-AddDurableCheckoutRequests';

describe('AddDurableCheckoutRequests1800004000000', () => {
  it('creates buyer-scoped durable identity and per-line outcome constraints', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddDurableCheckoutRequests1800004000000().up(runner);
    const ddl = executed.join('\n');

    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.checkout_request');
    expect(ddl).toContain('FOREIGN KEY ("buyerId") REFERENCES public.user(id) ON DELETE RESTRICT');
    expect(ddl).toContain('UNIQUE INDEX IF NOT EXISTS "UQ_checkout_request_buyer_key"');
    expect(ddl).toContain('CHECK ("payloadHash" ~');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.checkout_request_line');
    expect(ddl).toContain('UNIQUE INDEX IF NOT EXISTS "UQ_checkout_request_line_index"');
    expect(ddl).toContain('FOREIGN KEY ("orderId") REFERENCES public."order"(id) ON DELETE RESTRICT');
    expect(ddl).toContain('"claimToken" varchar(32) NULL');
    expect(ddl).toContain("status = 'processing' AND \"claimToken\" IS NOT NULL");
    expect(ddl).toContain("status = 'created' AND \"claimToken\" IS NULL AND \"orderId\" IS NOT NULL");
    expect(ddl).toContain("status = 'failed' AND \"claimToken\" IS NULL AND \"orderId\" IS NULL AND \"errorCode\" IS NOT NULL");
  });

  it('does not mutate or backfill existing orders', async () => {
    const executed: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { executed.push(sql); return []; }) };
    await new AddDurableCheckoutRequests1800004000000().up(runner);
    expect(executed.some((sql) => /INSERT\s+INTO\s+public\."order"/i.test(sql))).toBe(false);
    expect(executed.some((sql) => /UPDATE\s+public\."order"/i.test(sql))).toBe(false);
  });

  it('blocks destructive rollback of checkout history', async () => {
    await expect(new AddDurableCheckoutRequests1800004000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});
