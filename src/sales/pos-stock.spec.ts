import { readFileSync } from 'fs';
import { join } from 'path';
import { customerKey, PosStockService } from './pos-stock.service';

// POS part 3 (owner approved 2026-11-03): Stoo and Madeni.
describe('POS stock and debts', () => {
  it('upserts suppliers inside the active workspace rather than seller-wide', async () => {
    const statements: Array<{ sql: string; params: any[] }> = [];
    const db = {
      query: jest.fn(async (sql: string, params: any[]) => {
        statements.push({ sql, params });
        return [{ id: statements.length }];
      }),
    };
    const service = new PosStockService(db as any, {} as any);

    const first = await (service as any).supplierId(7, { workspaceId: 42 }, '  Same Supplier ', '0712 345 678');
    const second = await (service as any).supplierId(7, { workspaceId: 43 }, 'Same Supplier', null);
    const legacy = await (service as any).supplierId(7, undefined, 'Same Supplier', null);

    expect([first, second, legacy]).toEqual([1, 2, 3]);
    expect(statements[0].sql).toContain('ON CONFLICT ("sellerId", "workspaceId", lower(name))');
    expect(statements[0].sql).toContain('WHERE ("workspaceId" IS NOT NULL)');
    expect(statements[0].params).toEqual([7, 42, 'Same Supplier', '0712345678']);
    expect(statements[1].params).toEqual([7, 43, 'Same Supplier', null]);
    expect(statements[2].sql).toContain('ON CONFLICT ("sellerId", lower(name))');
    expect(statements[2].sql).toContain('WHERE ("workspaceId" IS NULL)');
    expect(statements[2].params).toEqual([7, null, 'Same Supplier', null]);
  });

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

  it('rejects duplicate products in a physical stock count instead of applying competing deltas', async () => {
    const query = jest.fn(async () => [{ ok: true }]);
    const transaction = jest.fn();
    const service = new PosStockService({ query, transaction } as any, {} as any);
    await expect(service.count(7, 19, {
      reason: 'Physical count',
      items: [{ productId: 4, counted: 8 }, { productId: 4, counted: 9 }],
    })).rejects.toThrow('Bidhaa moja si yako au idadi si sahihi.');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects fractional quantities and costs in legacy stock receipts before inventory changes', async () => {
    const query = jest.fn(async () => [{ ok: true }]);
    const transaction = jest.fn();
    const inventory = { adjustStock: jest.fn() };
    const service = new PosStockService({ query, transaction } as any, inventory as any);
    await expect(service.receive(7, 19, {
      items: [{ productId: 4, qty: 1.5, unitCost: 100 }],
    })).rejects.toThrow('Bidhaa moja si yako au idadi si sahihi.');
    await expect(service.receive(7, 19, {
      items: [{ productId: 4, qty: 1, unitCost: 100.5 }],
    })).rejects.toThrow('Bidhaa moja si yako au idadi si sahihi.');
    expect(transaction).not.toHaveBeenCalled();
    expect(inventory.adjustStock).not.toHaveBeenCalled();
  });

  it('rejects fractional legacy stock counts instead of rounding them', async () => {
    const query = jest.fn(async () => [{ ok: true }]);
    const transaction = jest.fn();
    const service = new PosStockService({ query, transaction } as any, {} as any);
    await expect(service.count(7, 19, {
      reason: 'Physical count', items: [{ productId: 4, counted: 2.5 }],
    })).rejects.toThrow('Bidhaa moja si yako au idadi si sahihi.');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('replays a legacy stock receipt after a lost response without applying stock twice', async () => {
    let storedReceipt: any = null;
    const dbQuery = jest.fn(async (sql: string) => (
      sql.includes("to_regclass('public.pos_debt_payment')") ? [{ ok: true }]
        : [{ id: 4, name: 'Item A', stock: 2 }]
    ));
    const managerQuery = jest.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes("to_regclass('public.pos_product_stock_configuration')")) return [{ ok: false }];
      if (sql.includes('FROM public.pos_stock_receipt') && sql.includes('"operationKey"')) {
        return storedReceipt ? [storedReceipt] : [];
      }
      if (sql.includes('INSERT INTO public.pos_stock_receipt')) {
        storedReceipt = {
          id: 91, total: params[4], unpaid: params[5],
          items: JSON.parse(params[3]), payloadHash: params[9],
        };
        return [{ id: 91 }];
      }
      return [];
    });
    const inventory = { adjustStock: jest.fn(async () => ({})) };
    const db = {
      query: dbQuery,
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, inventory as any);
    const body = {
      operationKey: '123e4567-e89b-42d3-a456-426614174000',
      items: [{ productId: 4, qty: 2, unitCost: 100 }],
    };

    const first = await service.receive(7, 19, body);
    const replay = await service.receive(7, 19, body);
    await expect(service.receive(7, 19, {
      ...body, items: [{ productId: 4, qty: 3, unitCost: 100 }],
    })).rejects.toThrow(/different payload/);

    expect(first).toMatchObject({ id: 91, idempotentReplay: false, total: 200 });
    expect(replay).toMatchObject({ id: 91, idempotentReplay: true, total: 200 });
    expect(inventory.adjustStock).toHaveBeenCalledTimes(1);
  });

  it('keeps a multi-item stock receipt atomic when a stock adjustment fails', async () => {
    const dbQuery = jest.fn()
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([
        { id: 4, name: 'Item A', stock: 2 },
        { id: 5, name: 'Item B', stock: 3 },
      ]);
    const managerQuery = jest.fn(async () => [{ id: 91 }]);
    const inventory = {
      adjustStock: jest.fn()
        .mockResolvedValueOnce({})
        .mockRejectedValueOnce(new Error('stock adjustment failed')),
    };
    const db = {
      query: dbQuery,
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, inventory as any);
    await expect(service.receive(7, 19, {
      items: [{ productId: 4, qty: 2, unitCost: 100 }, { productId: 5, qty: 1, unitCost: 200 }],
    })).rejects.toThrow('stock adjustment failed');
    expect(inventory.adjustStock).toHaveBeenNthCalledWith(1, 4, 2, expect.anything(), expect.objectContaining({ manager: expect.any(Object) }));
    expect(inventory.adjustStock).toHaveBeenNthCalledWith(2, 5, 1, expect.anything(), expect.objectContaining({ manager: expect.any(Object) }));
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO public.pos_stock_receipt'))).toBe(false);
  });

  it('blocks legacy receiving for products managed by POS stock locations', async () => {
    const dbQuery = jest.fn()
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([{ id: 4, name: 'Location item', stock: 5 }]);
    const managerQuery = jest.fn(async (sql: string) => (
      sql.includes('to_regclass') ? [{ ok: true }]
        : sql.includes('pos_product_stock_configuration') ? [{ productId: 4 }]
          : []
    ));
    const inventory = { adjustStock: jest.fn() };
    const db = {
      query: dbQuery,
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, inventory as any);
    await expect(service.receive(7, 19, {
      items: [{ productId: 4, qty: 2, unitCost: 100 }],
    })).rejects.toThrow(/location-aware receiving/i);
    expect(inventory.adjustStock).not.toHaveBeenCalled();
    expect(managerQuery.mock.calls.some(([sql]) =>
      String(sql).includes('INSERT INTO public.pos_stock_receipt'))).toBe(false);
  });

  it('blocks legacy physical counts for products managed by POS stock locations', async () => {
    const dbQuery = jest.fn()
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([{ id: 4, name: 'Location item', stock: 5 }]);
    const managerQuery = jest.fn(async (sql: string) => (
      sql.includes('FOR UPDATE') ? [{ id: 4, name: 'Location item', stock: 5 }]
        : sql.includes('to_regclass') ? [{ ok: true }]
          : sql.includes('pos_product_stock_configuration') ? [{ productId: 4 }]
            : []
    ));
    const inventory = { adjustStock: jest.fn() };
    const db = {
      query: dbQuery,
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, inventory as any);
    await expect(service.count(7, 19, {
      reason: 'Physical count', items: [{ productId: 4, counted: 8 }],
    })).rejects.toThrow(/location-aware stock counts/i);
    expect(inventory.adjustStock).not.toHaveBeenCalled();
  });

  it('scopes supplier debt receipts and payments to the supplier workspace', async () => {
    const statements: string[] = [];
    const db = {
      query: jest.fn(async (sql: string) => {
        statements.push(sql);
        if (sql.includes("to_regclass('public.pos_debt_payment')")) return [{ ok: true }];
        if (sql.includes('FROM public.sale s')) return [];
        if (sql.includes('FROM public.pos_supplier sp')) return [];
        return [];
      }),
    };
    const service = new PosStockService(db as any, {} as any);
    await service.debts(7, { workspaceId: 42, delegated: false } as any);
    const supplierQuery = statements.find((sql) => sql.includes('FROM public.pos_supplier sp'));
    expect(supplierQuery).toContain('r."workspaceId" IS NOT DISTINCT FROM sp."workspaceId"');
    expect(supplierQuery).toContain('lr."workspaceId" = sp."workspaceId"');
    expect(supplierQuery).toContain('p."workspaceId" IS NOT DISTINCT FROM sp."workspaceId"');
  });

  it('limits supplier payment balance to receipts and payments in that supplier workspace', async () => {
    const statements: string[] = [];
    const managerQuery = jest.fn(async (sql: string) => {
      statements.push(sql);
      if (sql.includes('FROM public.pos_supplier sp') && sql.includes('FOR UPDATE')) return [{ id: 8 }];
      if (sql.includes('AS owed')) return [{ owed: 100 }];
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.paySupplier(7, 19, {
      amount: 50, supplierId: 8, method: 'mpesa',
    }, { workspaceId: 42, delegated: false } as any)).resolves.toEqual({ paid: 50, left: 50 });
    const balanceQuery = statements.find((sql) => sql.includes('AS owed'));
    expect(balanceQuery).toContain('r."workspaceId" IS NOT DISTINCT FROM sp."workspaceId"');
    expect(balanceQuery).toContain('lr."workspaceId" = sp."workspaceId"');
    expect(balanceQuery).toContain('p."workspaceId" IS NOT DISTINCT FROM sp."workspaceId"');
  });

  it('rejects debt collection when the customer has no phone or usable name', async () => {
    const transaction = jest.fn();
    const service = new PosStockService({ query: jest.fn(async () => [{ ok: true }]), transaction } as any, {} as any);
    await expect(service.payCustomer(7, 19, { amount: 100, customerKey: 'n:' }))
      .rejects.toThrow('A customer phone number or name is required to identify this debt.');
    await expect(service.payCustomer(7, 19, { amount: 100, customerKey: '' }))
      .rejects.toThrow('A customer phone number or name is required to identify this debt.');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('takes the cashier shift lock before customer debt payment validation', async () => {
    const managerQuery = jest.fn(async () => []);
    const dbQuery = jest.fn(async (sql: string) => {
      if (sql.includes("to_regclass('public.pos_debt_payment')")) return [{ ok: true }];
      if (sql.includes('FROM public.sale s')) return [];
      return [];
    });
    const db = {
      query: dbQuery,
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.payCustomer(7, 19, { amount: 100, customerKey: 'p:712345678' }))
      .rejects.toThrow('Mteja huyu hana deni.');
    expect(managerQuery).toHaveBeenCalledWith(
      expect.stringContaining('pg_advisory_xact_lock'),
      [7, 19],
    );
  });

  it('blocks customer debt collection after the cashier shift has closed', async () => {
    const managerQuery = jest.fn(async (sql: string) => (
      sql.includes("to_regclass('public.pos_shift')") ? [{ ok: true }]
        : sql.includes('SELECT sh.status FROM public.pos_shift') ? [{ status: 'closed' }]
          : []
    ));
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.payCustomer(7, 19, {
      amount: 100, customerKey: 'p:712345678', method: 'cash',
    })).rejects.toThrow(/shift is closed/i);
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('FROM public.sale s'))).toBe(false);
  });

  it('blocks supplier payment after the cashier shift has closed', async () => {
    const managerQuery = jest.fn(async (sql: string) => (
      sql.includes("to_regclass('public.pos_shift')") ? [{ ok: true }]
        : sql.includes('SELECT sh.status FROM public.pos_shift') ? [{ status: 'closed' }]
          : []
    ));
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.paySupplier(7, 19, {
      amount: 100, supplierId: 8, method: 'cash',
    })).rejects.toThrow(/shift is closed/i);
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('FROM public.pos_supplier'))).toBe(false);
  });

  it('allows electronic customer debt collection after shift close', async () => {
    const managerQuery = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.sale s')) return [{
        id: 31, customerName: 'Neema', customerPhone: '0712345678', balanceDue: 100,
        total: 500, amountPaid: 400, paymentMethod: 'cash',
        payments: [{ method: 'cash', amount: 400 }],
      }];
      if (sql.includes('SELECT "balanceDue" FROM public.sale')) return [{ balanceDue: 100 }];
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.payCustomer(7, 19, {
      amount: 100, customerKey: 'p:712345678', method: 'mpesa',
    })).resolves.toEqual({ paid: 100, left: 0 });
    expect(managerQuery.mock.calls.some(([sql]) =>
      String(sql).includes("to_regclass('public.pos_shift')"))).toBe(false);
  });

  it('allows electronic supplier payment after shift close', async () => {
    const managerQuery = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.pos_supplier sp') && sql.includes('FOR UPDATE')) return [{ id: 8 }];
      if (sql.includes('AS owed')) return [{ owed: 100 }];
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.paySupplier(7, 19, {
      amount: 100, supplierId: 8, method: 'mpesa',
    })).resolves.toEqual({ paid: 100, left: 0 });
    expect(managerQuery.mock.calls.some(([sql]) =>
      String(sql).includes("to_regclass('public.pos_shift')"))).toBe(false);
  });

  it('rechecks customer debt after locking the sale rows', async () => {
    const managerQuery = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.sale s')) {
        return [{ id: 31, customerName: 'Neema', customerPhone: '0712345678', balanceDue: 100, total: 500 }];
      }
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.payCustomer(7, 19, {
      amount: 150, customerKey: 'p:712345678', method: 'cash',
    })).rejects.toThrow('Kiasi kinazidi deni lake.');
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('FOR UPDATE'))).toBe(true);
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO public.pos_debt_payment'))).toBe(false);
  });

  it('records later customer debt collections in sale tender history without double-counting the shift', async () => {
    const managerQuery = jest.fn(async (sql: string) => {
      if (sql.includes("to_regclass('public.pos_shift')")) return [{ ok: false }];
      if (sql.includes('FROM public.sale s')) return [{
        id: 31, customerName: 'Neema', customerPhone: '0712345678',
        balanceDue: 300, total: 500, amountPaid: 200, paymentMethod: 'mpesa',
        payments: [{ method: 'mpesa', amount: 200, reference: 'MPESA-1' }],
      }];
      if (sql.includes('SELECT "balanceDue" FROM public.sale')) return [{ balanceDue: 300 }];
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    const result = await service.payCustomer(7, 19, {
      amount: 120, customerKey: 'p:712345678', method: 'cash',
    });
    expect(result).toEqual({ paid: 120, left: 180 });
    const update = managerQuery.mock.calls.find(([sql]) =>
      String(sql).includes('payments = $3::jsonb'));
    expect(update?.[1]).toEqual([31, 120, JSON.stringify([
      { method: 'mpesa', amount: 200, reference: 'MPESA-1' },
      { method: 'cash', amount: 120, reference: null, kind: 'balance_collection' },
    ])]);
    expect(managerQuery.mock.calls.some(([sql]) =>
      String(sql).includes("INSERT INTO public.pos_debt_payment") &&
      String(sql).includes("'customer'"))).toBe(true);
  });

  it('rechecks supplier balance while holding the supplier row lock', async () => {
    const managerQuery = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.pos_supplier sp') && sql.includes('FOR UPDATE')) return [{ id: 8 }];
      if (sql.includes('AS owed')) return [{ owed: 100 }];
      return [];
    });
    const db = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: managerQuery })),
    };
    const service = new PosStockService(db as any, {} as any);
    await expect(service.paySupplier(7, 19, {
      amount: 150, supplierId: 8, method: 'cash',
    })).rejects.toThrow('Kiasi kinazidi deni lake.');
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('FOR UPDATE'))).toBe(true);
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO public.pos_debt_payment'))).toBe(false);
  });

  it('rejects invalid debt payment methods and supplier identifiers before opening a transaction', async () => {
    const transaction = jest.fn();
    const service = new PosStockService({
      query: jest.fn(async () => [{ ok: true }]), transaction,
    } as any, {} as any);

    await expect(service.payCustomer(7, 19, {
      amount: 100, customerKey: 'p:712345678', method: 'crypto',
    })).rejects.toThrow('Chagua njia sahihi ya malipo.');
    await expect(service.paySupplier(7, 19, {
      amount: 100, supplierId: 'not-an-id', method: 'cash',
    })).rejects.toThrow('Msambazaji hapatikani.');
    await expect(service.paySupplier(7, 19, {
      amount: 100, supplierId: 8, method: 'unknown',
    })).rejects.toThrow('Chagua njia sahihi ya malipo.');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('rejects fractional TZS amounts for customer and supplier debt payments', async () => {
    const transaction = jest.fn();
    const service = new PosStockService({
      query: jest.fn(async () => [{ ok: true }]), transaction,
    } as any, {} as any);
    await expect(service.payCustomer(7, 19, {
      amount: 100.5, customerKey: 'p:712345678', method: 'cash',
    })).rejects.toThrow('Andika kiasi sahihi.');
    await expect(service.paySupplier(7, 19, {
      amount: 100.5, supplierId: 8, method: 'cash',
    })).rejects.toThrow('Andika kiasi sahihi.');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('does not round fractional legacy debt balances when checking overpayment', async () => {
    const customerManager = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.sale s')) return [{
        id: 31, customerName: 'Neema', customerPhone: '0712345678',
        balanceDue: 100.5, total: 500, amountPaid: 399.5, paymentMethod: 'cash',
        payments: [{ method: 'cash', amount: 399.5 }],
      }];
      return [];
    });
    const customerDb = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: customerManager })),
    };
    const customerService = new PosStockService(customerDb as any, {} as any);
    await expect(customerService.payCustomer(7, 19, {
      amount: 101, customerKey: 'p:712345678', method: 'cash',
    })).rejects.toThrow('Kiasi kinazidi deni lake.');

    const supplierManager = jest.fn(async (sql: string) => {
      if (sql.includes('FROM public.pos_supplier sp') && sql.includes('FOR UPDATE')) return [{ id: 8 }];
      if (sql.includes('AS owed')) return [{ owed: 100.5 }];
      return [];
    });
    const supplierDb = {
      query: jest.fn(async () => [{ ok: true }]),
      transaction: jest.fn(async (callback: any) => callback({ query: supplierManager })),
    };
    const supplierService = new PosStockService(supplierDb as any, {} as any);
    await expect(supplierService.paySupplier(7, 19, {
      amount: 101, supplierId: 8, method: 'cash',
    })).rejects.toThrow('Kiasi kinazidi deni lake.');
    expect(supplierManager.mock.calls.some(([sql]) =>
      String(sql).includes('INSERT INTO public.pos_debt_payment'))).toBe(false);
  });

  it('rejects fractional TZS supplier unit costs for location receipts before transaction', async () => {
    const transaction = jest.fn();
    const service = new PosStockService({
      query: jest.fn(async () => [{ ok: true }]), transaction,
    } as any, {} as any);
    await expect(service.receiveAtLocation(7, 19, {
      stockLocationId: 3,
      operationKey: '11111111-1111-4111-8111-111111111111',
      items: [{ productId: 4, qty: 1, unitCost: 100.5 }],
    }, { workspaceId: 42 } as any)).rejects.toThrow('Bidhaa moja si yako au idadi si sahihi.');
    expect(transaction).not.toHaveBeenCalled();
  });

  it('replays a completed customer debt payment operation without creating another payment', async () => {
    const payloadHash = require('crypto').createHash('sha256').update(JSON.stringify({
      kind: 'customer', target: 'p:712345678', amount: 300, method: 'cash', workspaceId: 42,
    })).digest('hex');
    const managerQuery = jest.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 91, payloadHash, result: { paid: 300, left: 700 } }]);
    const service = new PosStockService({ query: jest.fn() } as any, {} as any);
    const result = await (service as any).beginDebtPaymentOperation(
      { query: managerQuery }, 7, 19, 42, 'customer',
      { operationKey: '11111111-1111-4111-8111-111111111111' }, 'p:712345678', 300, 'cash',
    );
    expect(result.replay).toEqual({ paid: 300, left: 700 });
    expect(managerQuery.mock.calls[0][0]).toContain('pg_advisory_xact_lock');
    expect(managerQuery.mock.calls[1][0]).toContain('FOR UPDATE');
    expect(managerQuery.mock.calls.some(([sql]) => String(sql).includes('INSERT INTO public.pos_debt_payment_operation'))).toBe(false);
  });

  it('rejects reuse of a debt payment operation key with a different payload', async () => {
    const managerQuery = jest.fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ id: 91, payloadHash: '0'.repeat(64), result: { paid: 300, left: 700 } }]);
    const service = new PosStockService({ query: jest.fn() } as any, {} as any);
    await expect((service as any).beginDebtPaymentOperation(
      { query: managerQuery }, 7, 19, 42, 'supplier',
      { operationKey: '11111111-1111-4111-8111-111111111111' }, 8, 300, 'cash',
    )).rejects.toThrow('Kitambulisho hiki tayari kimetumika kwa malipo tofauti.');
  });

  it('rejects malformed debt payment operation keys before database writes', async () => {
    const managerQuery = jest.fn();
    const service = new PosStockService({ query: jest.fn() } as any, {} as any);
    await expect((service as any).beginDebtPaymentOperation(
      { query: managerQuery }, 7, 19, 42, 'customer',
      { operationKey: 'not-a-uuid' }, 'p:712345678', 300, 'cash',
    )).rejects.toThrow('Kitambulisho cha muamala si sahihi.');
    expect(managerQuery).not.toHaveBeenCalled();
  });

  it('every query parameter carries its type', () => {
    for (const f of ['pos-stock.service.ts', 'pos-day.service.ts']) {
      const src = readFileSync(join(__dirname, f), 'utf8');
      const params = src.match(/\$\d+(::[a-z\[\]]+)?/g) || [];
      expect(params.filter((p) => !p.includes('::'))).toEqual([]);
    }
  });
});
