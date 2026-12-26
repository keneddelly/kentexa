import { AddPosExpenseIdempotency1800018000000 } from './1800018000000-AddPosExpenseIdempotency';

describe('AddPosExpenseIdempotency1800018000000', () => {
  it('adds workspace-safe retry identity to existing POS expenses', async () => {
    const statements: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => {
      statements.push(sql);
      return [];
    }) };
    await new AddPosExpenseIdempotency1800018000000().up(runner);
    const ddl = statements.join('\\n');
    expect(ddl).toContain('ALTER TABLE public.pos_expense');
    expect(ddl).toContain('"operationKey" uuid NULL');
    expect(ddl).toContain('"payloadHash" char(64) NULL');
    expect(ddl).toContain('UQ_pos_expense_operation_workspace');
    expect(ddl).toContain('UQ_pos_expense_operation_legacy');
    expect(ddl).toContain('CK_pos_expense_operation_pair');
  });

  it('does not permit deleting cash-drawer expense history', async () => {
    await expect(new AddPosExpenseIdempotency1800018000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});
