import { AddPosDebtPaymentIdempotency1800016000000 } from './1800016000000-AddPosDebtPaymentIdempotency';

describe('AddPosDebtPaymentIdempotency1800016000000', () => {
  it('creates scoped operation identity and immutable replay result storage', async () => {
    const statements: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => { statements.push(sql); return []; }) };
    await new AddPosDebtPaymentIdempotency1800016000000().up(runner);
    const ddl = statements.join('\n');
    expect(ddl).toContain('CREATE TABLE IF NOT EXISTS public.pos_debt_payment_operation');
    expect(ddl).toContain('"operationKey" uuid NOT NULL');
    expect(ddl).toContain('"payloadHash" char(64) NOT NULL');
    expect(ddl).toContain('UNIQUE ("sellerId","workspaceId",kind,"operationKey")');
    expect(ddl).toContain('result jsonb NULL');
  });

  it('does not permit deleting operational payment idempotency history', async () => {
    await expect(new AddPosDebtPaymentIdempotency1800016000000().down()).rejects.toThrow('intentionally non-reversible');
  });
});
