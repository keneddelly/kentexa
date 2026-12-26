import { ScopePosSuppliersByWorkspace1800014000000 } from './1800014000000-ScopePosSuppliersByWorkspace';

describe('ScopePosSuppliersByWorkspace1800014000000', () => {
  it('replaces seller-wide uniqueness with separate legacy and workspace namespaces', async () => {
    const query = jest.fn(async () => undefined);
    await new ScopePosSuppliersByWorkspace1800014000000().up({ query } as any);
    expect(query).toHaveBeenNthCalledWith(1, expect.stringContaining('DROP INDEX IF EXISTS public."UQ_pos_supplier_name"'));
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining(
      'ON public.pos_supplier ("sellerId", lower(name))',
    ));
    expect(query.mock.calls[1][0]).toContain('WHERE "workspaceId" IS NULL');
    expect(query).toHaveBeenNthCalledWith(3, expect.stringContaining(
      'ON public.pos_supplier ("sellerId", "workspaceId", lower(name))',
    ));
    expect(query.mock.calls[2][0]).toContain('WHERE "workspaceId" IS NOT NULL');
  });

  it('refuses an unsafe rollback after workspace-local duplicate names become valid', async () => {
    await expect(new ScopePosSuppliersByWorkspace1800014000000().down({ query: jest.fn() } as any))
      .rejects.toThrow(/not safely reversible/i);
  });
});
