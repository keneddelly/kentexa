import { readFileSync } from 'fs';
import { join } from 'path';
import { customerKey, PosStockService } from './pos-stock.service';

// POS part 3 (owner approved 2026-11-03): Stoo and Madeni.
describe('POS stock and debts', () => {
  it('one customer = same phone (any format), else same name', () => {
    expect(customerKey('0712 345 678', 'Neema')).toBe('p:712345678');
    expect(customerKey('+255712345678', 'N. Juma')).toBe('p:712345678');
    expect(customerKey(null, ' Neema Juma ')).toBe('n:neema juma');
  });


  it('scopes the low-stock overview to the authenticated workspace when enforcement is enabled', async () => {
    const previous = process.env.OWNERSHIP_FLAG_SALE_WORKSPACE_ENFORCE;
    process.env.OWNERSHIP_FLAG_SALE_WORKSPACE_ENFORCE = 'true';
    try {
      const query = jest.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ ok: false }]);
      const service = new PosStockService({ query } as any, {} as any);
      await service.stock(7, { workspaceId: 42, delegated: false } as any);
      expect(query.mock.calls[0][0]).toContain('p."workspaceId" = $2::int');
      expect(query.mock.calls[0][0]).toContain('s."workspaceId" = $3::int');
      expect(query.mock.calls[0][1]).toEqual([7, 42, 42]);
    } finally {
      if (previous === undefined) delete process.env.OWNERSHIP_FLAG_SALE_WORKSPACE_ENFORCE;
      else process.env.OWNERSHIP_FLAG_SALE_WORKSPACE_ENFORCE = previous;
    }
  });

  it('every query parameter carries its type', () => {
    for (const f of ['pos-stock.service.ts', 'pos-day.service.ts']) {
      const src = readFileSync(join(__dirname, f), 'utf8');
      const params = src.match(/\$\d+(::[a-z\[\]]+)?/g) || [];
      expect(params.filter((p) => !p.includes('::'))).toEqual([]);
    }
  });
});
