import { AddPosStockReceiptIdempotency1800017000000 } from './1800017000000-AddPosStockReceiptIdempotency';

describe('AddPosStockReceiptIdempotency1800017000000', () => {
  it('adds nullable retry identity to existing receipts with workspace-safe unique indexes', async () => {
    const statements: string[] = [];
    const runner: any = { query: jest.fn(async (sql: string) => {
      statements.push(sql);
      return [];
    }) };
    await new AddPosStockReceiptIdempotency1800017000000().up(runner);
    const ddl = statements.join('\\n');
    expect(ddl).toContain('ALTER TABLE public.pos_stock_receipt');
    expect(ddl).toContain('"operationKey" uuid NULL');
    expect(ddl).toContain('"payloadHash" char(64) NULL');
    expect(ddl).toContain('UQ_pos_stock_receipt_operation_workspace');
    expect(ddl).toContain('UQ_pos_stock_receipt_operation_legacy');
    expect(ddl).toContain('CK_pos_stock_receipt_operation_pair');
  });

  it('does not permit deleting stock receipt and supplier-debt history', async () => {
    await expect(new AddPosStockReceiptIdempotency1800017000000().down())
      .rejects.toThrow('intentionally non-reversible');
  });
});
