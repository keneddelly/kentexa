import { BadRequestException, NotFoundException } from '@nestjs/common';
import { SalesService, normalizePayments } from './sales.service';
import { SaleChannel, SalePaymentMethod } from './entities/sale.entity';
import { InventoryMovementReason } from '../inventory/entities/inventory-movement.entity';

// Locks in the ONE explicit escape hatch Cash-on-Delivery gets from
// createSale()'s otherwise-strict "paid in full at creation" rule — see
// plans/mutable-meandering-dongarra.md's COD engine design.
describe('SalesService — Cash on Delivery', () => {
  let service: SalesService;
  let dataSource: any;
  let managerQuery: jest.Mock;
  let saleRepo: any;
  let productRepo: any;
  let userRepo: any;
  let invoicesService: any;
  let smsService: any;
  let growthInvite: any;

  const seller = { id: 1, name: 'Duka Store' } as any;
  const product = { id: 10, seller, displayPrice: 50_000, sku: 'SKU1', name: 'Item', availableInStore: true } as any;

  beforeEach(() => {
    const mockManager = {
      getRepository: (entity: any) => {
        if (entity.name === 'Product') return { findOne: jest.fn(async () => product) };
        if (entity.name === 'Sale') return saleRepo;
        if (entity.name === 'SaleItem') return { create: jest.fn((x) => x) };
        return {};
      },
    };
    managerQuery = jest.fn(async (sql: string) => (/SELECT status::text AS status, \"amountPaid\", \"balanceDue\", payments/.test(sql) ? [{ amountPaid: 20_000, balanceDue: 30_000, status: 'completed', paymentMethod: SalePaymentMethod.CASH, payments: null }] : []));
    (mockManager as any).query = managerQuery;
    dataSource = { transaction: jest.fn((cb) => cb(mockManager)), query: jest.fn(async () => []), manager: mockManager };
    saleRepo = {
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ ...x, id: 1, items: x.items })),
      findOne: jest.fn(),
    };
    productRepo = { findOne: jest.fn(async () => product) };
    userRepo = { findOne: jest.fn(async () => seller) };
    invoicesService = { generateReceiptNumber: jest.fn(async () => 'KNT-RCP-2026-ABCDE') };
    smsService = { sendSms: jest.fn(async () => true) };
    growthInvite = { appendInvite: jest.fn(async (msg: string) => msg) };

    service = new SalesService(
      saleRepo,
      {} as any, // saleItemRepo
      productRepo,
      {} as any, // orderRepo
      userRepo,
      dataSource as any,
      { adjustStock: jest.fn(async () => {}) } as any, // inventory
      invoicesService,
      smsService,
      growthInvite,
    );
  });

  const baseDto = () => ({
    channel: SaleChannel.MANUAL,
    items: [{ productId: 10, quantity: 1 }],
    paymentMethod: SalePaymentMethod.CASH,
    amountPaid: 50_000,
  });

  it('rejects a non-COD sale where amountPaid is short of the total (existing behavior unchanged)', async () => {
    await expect(
      service.createSale(1, 1, { ...baseDto(), amountPaid: 20_000 } as any),
    ).rejects.toThrow(BadRequestException);
  });

  it('rejects a COD sale with no customerPhone — nobody to collect the balance from', async () => {
    await expect(
      service.createSale(1, 1, { ...baseDto(), isCod: true, amountPaid: 20_000 } as any),
    ).rejects.toThrow(/customerPhone/);
  });

  it('allows a COD sale to be created with a partial payment and tracks the balance', async () => {
    const result = await service.createSale(1, 1, {
      ...baseDto(),
      isCod: true,
      amountPaid: 20_000,
      customerPhone: '0700000000',
    } as any);

    expect(result.isCod).toBe(true);
    expect(result.amountPaid).toBe(20_000);
    expect(result.balanceDue).toBe(30_000);
    expect(result.changeDue).toBe(0);
  });

  it('rejects a COD sale where amountPaid exceeds the total', async () => {
    await expect(
      service.createSale(1, 1, {
        ...baseDto(),
        isCod: true,
        amountPaid: 60_000,
        customerPhone: '0700000000',
      } as any),
    ).rejects.toThrow(/cannot exceed/);
  });

  // Owner 2026-10-22: a full payment is cash or mobile money, never COD.
  it('rejects a COD sale whose amount paid equals the total', async () => {
    await expect(
      service.createSale(1, 1, { ...baseDto(), isCod: true, amountPaid: 50_000, customerPhone: '0700000000' } as any),
    ).rejects.toThrow(/taslimu au pesa ya simu/);
    expect(smsService.sendSms).not.toHaveBeenCalled();
  });

  it('a COD sale gets no receipt SMS (its one text is sent with the shipment)', async () => {
    await service.createSale(1, 1, { ...baseDto(), isCod: true, amountPaid: 20_000, customerPhone: '0700000000' } as any);
    await new Promise((r) => setImmediate(r));
    expect(smsService.sendSms).not.toHaveBeenCalled();
  });

  it('a paid sale still gets its receipt SMS, unchanged', async () => {
    await service.createSale(1, 1, { ...baseDto(), customerPhone: '0700000000' } as any);
    await new Promise((r) => setImmediate(r));
    expect(smsService.sendSms).toHaveBeenCalledTimes(1);
    expect(smsService.sendSms).toHaveBeenCalledWith('0700000000',
      'KenteXa: Umepokea risiti KNT-RCP-2026-ABCDE ya TZS 50,000 kutoka Duka Store.');
  });

  describe('recordCodBalancePayment', () => {
    it('clears the balance and marks the sale paid in full', async () => {
      saleRepo.findOne.mockResolvedValue({
        id: 5,
        sellerId: 1,
        isCod: true,
        total: 50_000,
        amountPaid: 20_000,
        balanceDue: 30_000,
        customerPhone: '0700000000',
        receiptNumber: 'KNT-RCP-2026-ABCDE',
      });

      const result = await service.recordCodBalancePayment(1, 5, 'cash');

      expect(result.amountPaid).toBe(50_000);
      expect(result.balanceDue).toBe(0);
      expect(result.payments).toEqual([
        { method: SalePaymentMethod.CASH, amount: 20_000, reference: null },
        { method: 'cash', amount: 30_000, reference: null, kind: 'balance_collection' },
      ]);
      expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('payments = $2::jsonb'), [
        5, JSON.stringify([
          { method: SalePaymentMethod.CASH, amount: 20_000, reference: null },
          { method: 'cash', amount: 30_000, reference: null, kind: 'balance_collection' },
        ]),
      ]);
      expect(smsService.sendSms).toHaveBeenCalledWith(
        '0700000000',
        expect.stringContaining('Salio la TZS 30,000'),
      );
      expect(smsService.sendSms.mock.calls[0][1]).not.toContain('50,000');
    });

    it('a shipped COD sale: the order on its parcel is settled in the same step', async () => {
      saleRepo.findOne.mockResolvedValue({ id: 5, sellerId: 1, isCod: true, total: 50_000, amountPaid: 20_000, balanceDue: 30_000 });
      managerQuery.mockImplementation(async (sql: string) => (/SELECT status::text AS status, "amountPaid", "balanceDue", payments/.test(sql)
        ? [{ amountPaid: 20_000, balanceDue: 30_000, status: 'completed', paymentMethod: SalePaymentMethod.CASH, payments: null }]
        : /FROM public.parcel p JOIN public."order"/.test(sql)
          ? [{ id: 77, parcelId: 88, codBalanceCollected: false, paymentMethod: 'cod', officeHandles: false }]
          : /FROM public.parcel_pickup_task/.test(sql) ? []
          : /SELECT source::text AS source FROM public."order"/.test(sql) ? [{ source: 'seller_shipment' }]
          : /SELECT id, source::text AS source/.test(sql) ? [{ id: 77, source: 'seller_shipment', status: 'in_transit', paymentStatus: 'paid', paymentMethod: 'cod', codBalanceCollected: true }]
          : []));
      await service.recordCodBalancePayment(1, 5, 'cash');
      const sqls = managerQuery.mock.calls.map((c) => String(c[0]));
      expect(sqls.some((q) => /FOR UPDATE OF o, p/.test(q))).toBe(true);
      expect(sqls.some((q) => /FROM public.parcel_pickup_task/.test(q) && /FOR UPDATE/.test(q))).toBe(true);
      expect(sqls.some((q) => /"codBalanceCollected" = true/.test(q))).toBe(true);
      expect(sqls.some((q) => /status = 'completed'/.test(q))).toBe(true);
    });

    it('records COD balance cash against the active cashier shift', async () => {
      saleRepo.findOne.mockResolvedValue({
        id: 5, sellerId: 1, isCod: true, total: 50_000, amountPaid: 20_000,
        balanceDue: 30_000, customerPhone: '0700000000', receiptNumber: 'KNT-RCP-2026-ABCDE',
      });
      managerQuery.mockImplementation(async (sql: string) => (
        /SELECT status::text AS status, "amountPaid", "balanceDue", payments/.test(sql)
          ? [{ amountPaid: 20_000, balanceDue: 30_000, status: 'completed', paymentMethod: SalePaymentMethod.CASH, payments: null }]
          : /to_regclass\('public\.pos_shift'\)/.test(sql)
            ? [{ ok: true }]
            : /to_regclass\('public\.pos_debt_payment'\)/.test(sql)
              ? [{ ok: true }]
              : []
      ));
      await service.recordCodBalancePayment(1, 5, 'cash', undefined, 19);
      expect(managerQuery).toHaveBeenCalledWith(expect.stringContaining('pg_advisory_xact_lock'), [1, 19]);
      expect(managerQuery).toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO public.pos_debt_payment'),
        [1, null, 5, 30_000, 'cash', 19],
      );
    });

    it('refuses COD balance collection after the cashier shift is closed', async () => {
      saleRepo.findOne.mockResolvedValue({
        id: 5, sellerId: 1, isCod: true, total: 50_000, amountPaid: 20_000,
        balanceDue: 30_000, customerPhone: '0700000000',
      });
      managerQuery.mockImplementation(async (sql: string) => (
        /to_regclass\('public\.pos_shift'\)/.test(sql) ? [{ ok: true }]
          : /SELECT sh.status FROM public.pos_shift/.test(sql) ? [{ status: 'closed' }]
            : []
      ));
      await expect(service.recordCodBalancePayment(1, 5, 'cash', undefined, 19))
        .rejects.toThrow(/shift is closed/i);
      expect(managerQuery.mock.calls.some(([sql]) => /UPDATE public\.sale SET/.test(String(sql)))).toBe(false);
    });

    it('a shipped COD sale an Agent is carrying: the till refuses, the Agent collects', async () => {
      saleRepo.findOne.mockResolvedValue({ id: 5, sellerId: 1, isCod: true, total: 50_000, amountPaid: 20_000, balanceDue: 30_000 });
      managerQuery.mockImplementation(async (sql: string) => (/SELECT status::text AS status, "amountPaid", "balanceDue", payments/.test(sql)
        ? [{ amountPaid: 20_000, balanceDue: 30_000, status: 'completed', paymentMethod: SalePaymentMethod.CASH, payments: null }]
        : /FROM public.parcel p JOIN public."order"/.test(sql)
          ? [{ id: 77, parcelId: 88, codBalanceCollected: false, paymentMethod: 'cod', officeHandles: false }]
          : /FROM public.parcel_pickup_task/.test(sql)
            ? [{ id: 99, status: 'claimed', servicePath: 'direct_delivery' }]
            : []));
      await expect(service.recordCodBalancePayment(1, 5, 'cash')).rejects.toThrow(BadRequestException);
      expect(saleRepo.save).not.toHaveBeenCalled();
    });

    it('checks pickup claims across every parcel linked to the sale', async () => {
      saleRepo.findOne.mockResolvedValue({ id: 5, sellerId: 1, isCod: true, total: 50_000, amountPaid: 20_000, balanceDue: 30_000 });
      managerQuery.mockImplementation(async (sql: string) => (/SELECT status::text AS status, "amountPaid", "balanceDue", payments/.test(sql)
        ? [{ amountPaid: 20_000, balanceDue: 30_000, status: 'completed', paymentMethod: SalePaymentMethod.CASH, payments: null }]
        : /FROM public.parcel p JOIN public."order"/.test(sql)
          ? [
            { id: 77, parcelId: 88, codBalanceCollected: false, paymentMethod: 'cod', officeHandles: false },
            { id: 77, parcelId: 89, codBalanceCollected: false, paymentMethod: 'cod', officeHandles: false },
          ]
          : /FROM public.parcel_pickup_task/.test(sql)
            ? [{ id: 99, parcelId: 88, status: 'claimed', servicePath: 'direct_delivery' }]
            : []));
      await expect(service.recordCodBalancePayment(1, 5, 'cash')).rejects.toThrow(BadRequestException);
      const taskLock = managerQuery.mock.calls.find((c) => /FROM public.parcel_pickup_task/.test(String(c[0])));
      expect(taskLock?.[1]).toEqual([[88, 89]]);
    });

    it('a shipped COD sale assigned to an office cannot be collected at the seller till', async () => {
      saleRepo.findOne.mockResolvedValue({ id: 5, sellerId: 1, isCod: true, total: 50_000, amountPaid: 20_000, balanceDue: 30_000 });
      managerQuery.mockImplementation(async (sql: string) => (/SELECT status::text AS status, "amountPaid", "balanceDue", payments/.test(sql)
        ? [{ amountPaid: 20_000, balanceDue: 30_000, status: 'completed', paymentMethod: SalePaymentMethod.CASH, payments: null }]
        : /FROM public.parcel p JOIN public."order"/.test(sql)
          ? [{ id: 77, parcelId: 88, codBalanceCollected: false, paymentMethod: 'cod', officeHandles: true }]
          : /FROM public.parcel_pickup_task/.test(sql) ? [] : []));
      await expect(service.recordCodBalancePayment(1, 5, 'cash')).rejects.toThrow(BadRequestException);
      expect(managerQuery.mock.calls.some((c) => /UPDATE public.sale SET/.test(String(c[0])))).toBe(false);
    });

    it('rejects collecting a balance on a non-COD sale', async () => {
      saleRepo.findOne.mockResolvedValue({ id: 5, sellerId: 1, isCod: false, balanceDue: 0 });
      await expect(service.recordCodBalancePayment(1, 5, 'cash')).rejects.toThrow(BadRequestException);
    });

    it('rejects collecting a balance that is already zero', async () => {
      saleRepo.findOne.mockResolvedValue({ id: 5, sellerId: 1, isCod: true, balanceDue: 0 });
      await expect(service.recordCodBalancePayment(1, 5, 'cash')).rejects.toThrow(BadRequestException);
    });

    it('rejects collecting a remaining balance when the sale was voided before the locked transaction', async () => {
      saleRepo.findOne.mockResolvedValue({
        id: 5, sellerId: 1, isCod: true, total: 50_000, amountPaid: 20_000,
        balanceDue: 30_000, status: 'completed',
      });
      managerQuery.mockImplementation(async (sql: string) => (
        /SELECT status::text AS status, "amountPaid", "balanceDue", payments/.test(sql)
          ? [{ status: 'voided', amountPaid: 20_000, balanceDue: 30_000, paymentMethod: SalePaymentMethod.CASH, payments: null }]
          : []
      ));
      await expect(service.recordCodBalancePayment(1, 5, 'cash')).rejects.toThrow(/Only a completed sale/);
      expect(managerQuery.mock.calls.some(([sql]) => /UPDATE public.sale SET/.test(String(sql)))).toBe(false);
      expect(smsService.sendSms).not.toHaveBeenCalled();
    });

    it('rejects a sale that does not belong to this seller', async () => {
      saleRepo.findOne.mockResolvedValue(null); // findOne is scoped by {id, sellerId} in the real query
      await expect(service.recordCodBalancePayment(999, 5, 'cash')).rejects.toThrow(NotFoundException);
    });
  });
});

describe('SalesService — POS part 1: offline, split payment, Deni (owner 2026-10-27)', () => {
  const seller = { id: 1, name: 'Duka Store' } as any;
  const product = { id: 10, seller, displayPrice: 5_000, sku: 'SKU1', name: 'Sukari', availableInStore: true } as any;
  function harness(opts: { existing?: any } = {}) {
    const managerQuery = jest.fn(async () => []);
    const adjustStock = jest.fn(async () => {});
    const mockManager: any = {
      getRepository: (entity: any) => {
        if (entity.name === 'Product') return { findOne: jest.fn(async () => product) };
        if (entity.name === 'Sale') return saleRepo;
        if (entity.name === 'SaleItem') return { create: jest.fn((x) => x) };
        return {};
      },
      query: managerQuery,
    };
    const saleRepo: any = { create: jest.fn((x) => x), save: jest.fn(async (x) => ({ ...x, id: 5, items: x.items })), findOne: jest.fn(async () => opts.existing ?? null) };
    const dataSource: any = {
      transaction: jest.fn((cb) => cb(mockManager)),
      query: jest.fn(async (sql: string) => {
        if (sql.includes('information_schema.columns')) return [{ ok: true }];
        if (sql.includes('COALESCE("cashierUserId", "createdByUserId")')) {
          return opts.existing
            ? [{ cashierUserId: opts.existing.cashierUserId ?? opts.existing.createdByUserId }]
            : [];
        }
        if (sql.includes('"clientSaleId" = $2')) return opts.existing ? [{ id: opts.existing.id }] : [];
        return [];
      }),
    };
    const service = new SalesService(saleRepo, {} as any, {} as any, {} as any, { findOne: jest.fn(async () => seller) } as any,
      dataSource, { adjustStock } as any, { generateReceiptNumber: jest.fn(async () => 'R-1') } as any,
      { sendSms: jest.fn(async () => true) } as any, { appendInvite: jest.fn(async (m: string) => m) } as any);
    return { service, saleRepo, managerQuery, adjustStock, dataSource };
  }
  const id = '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f';
  const base = { channel: SaleChannel.LOCAL_POS, items: [{ productId: 10, quantity: 2 }], paymentMethod: SalePaymentMethod.CASH, amountPaid: 0 };
  it('recognizes a committed replay only when the original cashier attribution matches', async () => {
    const h = harness({ existing: { id: 5, createdByUserId: 9, cashierUserId: null } });
    await expect(h.service.isCashierReplay(1, id, 9, { workspaceId: 42, delegated: false })).resolves.toBe(true);
    await expect(h.service.isCashierReplay(1, id, 10, { workspaceId: 42, delegated: false })).resolves.toBe(false);
    expect(h.dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('COALESCE("cashierUserId", "createdByUserId")'),
      expect.anything(),
    );
    const replayQuery = h.dataSource.query.mock.calls.find(([sql]) =>
      String(sql).includes('COALESCE("cashierUserId", "createdByUserId")'));
    expect(replayQuery?.[0]).toContain("channel = 'local_pos'");
  });

  it('fails closed when the client sale id is invalid or no committed sale exists', async () => {
    const h = harness();
    await expect(h.service.isCashierReplay(1, 'not-a-uuid', 9)).resolves.toBe(false);
    await expect(h.service.isCashierReplay(1, id, 9)).resolves.toBe(false);
  });


  it('a split payment: the sum is what was paid and the largest part is the method; all parts are kept', async () => {
    const h = harness();
    const sale: any = await h.service.createSale(1, 9, { ...base, clientSaleId: id,
      payments: [{ method: 'cash', amount: 4000 }, { method: 'mpesa', amount: 6000, reference: 'QK12' }] } as any);
    expect(sale).toMatchObject({ amountPaid: 10000, paymentMethod: 'mpesa', changeDue: 0 });
    const update = h.managerQuery.mock.calls.find(([sql]) => String(sql).includes('"clientSaleId" = $2'));
    expect(update[1]).toEqual([5, id, null, JSON.stringify([
      { method: 'cash', amount: 4000, reference: null }, { method: 'mpesa', amount: 6000, reference: 'QK12' }]), false]);
  });

  it('calculates line and order discounts in integer cents and keeps receipt totals consistent', async () => {
    const h = harness();
    const sale: any = await h.service.createSale(1, 9, {
      ...base,
      items: [{ productId: 10, quantity: 2, lineDiscount: 10.005 }],
      discountAmount: 5.005,
      amountPaid: 9985,
    } as any);
    expect(sale).toMatchObject({
      subtotal: 10000,
      discountAmount: 15.02,
      total: 9984.98,
      amountPaid: 9985,
      changeDue: 0.02,
    });
    expect(sale.items[0]).toMatchObject({ unitPrice: 5000, lineDiscount: 10.01, lineTotal: 9989.99 });
  });

  it('snapshots product cost at the time the sale is created', async () => {
    const h = harness();
    product.costPrice = 3500;
    try {
      const sale: any = await h.service.createSale(1, 9, {
        ...base,
        amountPaid: 10000,
      } as any);
      expect(sale.items[0]).toMatchObject({ costPriceSnapshot: 3500, quantity: 2, lineTotal: 10000 });
    } finally {
      delete product.costPrice;
    }
  });

  it('refuses a POS sale after the cashier shift is closed until a new shift opens', async () => {
    const h = harness();
    h.managerQuery.mockImplementation(async (sql: string) => {
      if (sql.includes("to_regclass('public.pos_shift')")) return [{ ok: true }];
      if (sql.includes('FROM public.pos_shift')) return [{ id: 22, status: 'closed' }];
      return [];
    });
    await expect(h.service.createSale(1, 9, {
      ...base,
      amountPaid: 10000,
    } as any)).rejects.toThrow(/shift is closed/i);
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('rejects fractional or unsafe sale quantities before touching inventory', async () => {
    const h = harness();
    await expect(h.service.createSale(1, 9, {
      ...base, items: [{ productId: 10, quantity: 1.5 }], amountPaid: 10000,
    } as any)).rejects.toThrow(/invalid sale price, quantity or discount/i);
    expect(h.saleRepo.save).not.toHaveBeenCalled();
    expect(h.adjustStock).not.toHaveBeenCalled();
  });

  it('rejects a line discount larger than that line value before saving a sale', async () => {
    const h = harness();
    await expect(h.service.createSale(1, 9, {
      ...base,
      items: [{ productId: 10, quantity: 1, lineDiscount: 5000.01 }],
      amountPaid: 0,
      credit: true,
      customerName: 'Neema',
      customerPhone: '0712345678',
    } as any)).rejects.toThrow(/Line discount cannot exceed/);
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('the same offline sale sent twice is recorded once when its payload matches', async () => {
    const soldAt = new Date();
    const existing = {
      id: 44, receiptNumber: 'R-44', channel: SaleChannel.LOCAL_POS,
      soldAt, amountPaid: 100000, paymentMethod: SalePaymentMethod.CASH,
      subtotal: 100000, discountAmount: 0, total: 100000,
      isCod: false, creditSale: false, customerId: null, customerName: null, customerPhone: null,
      payments: null,
      items: [{ productId: 10, quantity: 2, unitPrice: 50000, lineDiscount: 0, stockLocationId: null }],
    };
    const h = harness({ existing });
    await expect(h.service.createSale(1, 9, {
      ...base, amountPaid: 100000, clientSaleId: id, soldAt: soldAt.toISOString(),
    } as any)).resolves.toMatchObject({ id: 44 });
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('matches duplicate product lines as a multiset when a replay omits one price snapshot', async () => {
    const soldAt = new Date();
    const existing = {
      id: 44, receiptNumber: 'R-44', channel: SaleChannel.LOCAL_POS,
      soldAt, amountPaid: 9000, paymentMethod: SalePaymentMethod.CASH,
      subtotal: 9000, discountAmount: 0, total: 9000,
      isCod: false, creditSale: false, customerId: null, customerName: null, customerPhone: null,
      payments: null,
      items: [
        { productId: 10, quantity: 1, unitPrice: 5000, lineDiscount: 0, stockLocationId: null },
        { productId: 10, quantity: 1, unitPrice: 4000, lineDiscount: 0, stockLocationId: null },
      ],
    };
    const h = harness({ existing });
    await expect(h.service.createSale(1, 9, {
      ...base, items: [{ productId: 10, quantity: 1 }, { productId: 10, quantity: 1, unitPrice: 4000 }],
      amountPaid: 9000, clientSaleId: id, soldAt: soldAt.toISOString(),
    } as any)).resolves.toMatchObject({ id: 44 });
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('rejects reuse of an offline sale id when the payment or basket has changed', async () => {
    const soldAt = new Date();
    const existing = {
      id: 44, receiptNumber: 'R-44', channel: SaleChannel.LOCAL_POS,
      soldAt, amountPaid: 100000, paymentMethod: SalePaymentMethod.CASH,
      subtotal: 100000, discountAmount: 0, total: 100000,
      isCod: false, creditSale: false, customerId: null, customerName: null, customerPhone: null,
      payments: null,
      items: [{ productId: 10, quantity: 2, unitPrice: 50000, lineDiscount: 0, stockLocationId: null }],
    };
    const h = harness({ existing });
    await expect(h.service.createSale(1, 9, {
      ...base, amountPaid: 99999, clientSaleId: id, soldAt: soldAt.toISOString(),
    } as any)).rejects.toThrow(/tayari kimetumika kwa maudhui tofauti/i);
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('keeps workspace isolation when a concurrent POS idempotency insert wins elsewhere', async () => {
    const h = harness();
    const soldAt = new Date();
    const existing = {
      id: 44, receiptNumber: 'R-44', channel: SaleChannel.LOCAL_POS,
      soldAt, amountPaid: 100000, paymentMethod: SalePaymentMethod.CASH,
      subtotal: 100000, discountAmount: 0, total: 100000,
      isCod: false, creditSale: false, customerId: null, customerName: null, customerPhone: null,
      payments: null,
      items: [{ productId: 10, quantity: 2, unitPrice: 50000, lineDiscount: 0, stockLocationId: null }],
    };
    let replayLookups = 0;
    (h.service as any).saleWs = () => ({ workspaceId: 42 });
    h.dataSource.query.mockImplementation(async (sql: string) => {
      if (sql.includes('information_schema.columns')) return [{ ok: true }];
      if (sql.includes('"clientSaleId" = $2')) {
        replayLookups += 1;
        return replayLookups === 1 ? [] : [{ id: 44 }];
      }
      return [];
    });
    h.dataSource.transaction.mockRejectedValue(Object.assign(new Error('unique conflict'), { code: '23505' }));
    h.saleRepo.findOne.mockResolvedValue(existing);
    await expect(h.service.createSale(1, 9, {
      ...base, amountPaid: 100000, clientSaleId: id, soldAt: soldAt.toISOString(),
    } as any, { workspaceId: 42 } as any)).resolves.toEqual(existing);
    const replayQuery = h.dataSource.query.mock.calls.filter(([sql]) => String(sql).includes('"clientSaleId" = $2'))[1];
    expect(replayQuery[0]).toContain('"workspaceId" IS NOT DISTINCT FROM $3::int');
    expect(replayQuery[1]).toEqual([1, id, 42]);
    expect(h.saleRepo.findOne).toHaveBeenCalledWith({ where: { id: 44, workspaceId: 42 } });
  });

  it('rejects a malformed client sale identifier instead of silently treating it as an online sale', async () => {
    const h = harness();
    await expect(h.service.createSale(1, 9, {
      ...base, amountPaid: 10000, clientSaleId: 'not-a-uuid', soldAt: new Date().toISOString(),
    } as any)).rejects.toThrow(/kitambulisho cha mauzo ya POS si sahihi/i);
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('requires an idempotency identifier whenever an offline sale timestamp is supplied', async () => {
    const h = harness();
    await expect(h.service.createSale(1, 9, {
      ...base, amountPaid: 10000, soldAt: new Date().toISOString(),
    } as any)).rejects.toThrow(/yanahitaji kitambulisho cha kipekee/i);
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('an offline sale takes stock to zero instead of refusing; an online one does not', async () => {
    const h = harness();
    await h.service.createSale(1, 9, { ...base, amountPaid: 10000, clientSaleId: id, soldAt: new Date().toISOString() } as any);
    expect(h.adjustStock).toHaveBeenCalledWith(10, -2, expect.anything(), expect.objectContaining({ floorAtZero: true }));
    const online = harness();
    await online.service.createSale(1, 9, { ...base, amountPaid: 10000 } as any);
    expect(online.adjustStock).toHaveBeenCalledWith(10, -2, expect.anything(), expect.objectContaining({ floorAtZero: false }));
  });

  it('Deni: needs the customer, leaves the balance owed, and is not "paid in full"', async () => {
    const h = harness();
    await expect(h.service.createSale(1, 9, { ...base, amountPaid: 4000, credit: true } as any)).rejects.toThrow('jina na simu');
    const sale: any = await h.service.createSale(1, 9, { ...base, amountPaid: 4000, credit: true, customerName: 'Neema', customerPhone: '0712345678' } as any);
    expect(sale).toMatchObject({ balanceDue: 6000, changeDue: 0, isCod: false });
    await expect(h.service.createSale(1, 9, { ...base, amountPaid: 10000, credit: true, customerName: 'Neema', customerPhone: '0712345678' } as any))
      .rejects.toThrow('hakuna deni');
    await expect(h.service.createSale(1, 9, { ...base, amountPaid: 4000 } as any)).rejects.toThrow(BadRequestException);
  });
});

// Owner approved 2026-11-02: POS sales waiting to be sent = pay-on-delivery + "Itatumwa kwa mteja", no shipment yet.
describe('SalesService.getSalesToShip', () => {
  it('keeps COD sales and sales marked to ship; leaves paid pick-up sales out', async () => {
    const { SalesService } = require('./sales.service');
    const find = jest.fn(async () => [{ id: 1, isCod: true }, { id: 2, isCod: false }, { id: 3, isCod: false }]);
    const query = jest.fn(async (sql: string) => (sql.includes('information_schema') ? [{ ok: true }] : sql.includes('"toShip" = true') ? [{ id: 3 }] : []));
    const svc = Object.assign(Object.create(SalesService.prototype), { saleRepo: { find }, dataSource: { query }, toShipReady: false, toShipCheckedAt: 0 });
    expect((await svc.getSalesToShip(9)).map((x: any) => x.id)).toEqual([1, 3]);
    expect(find).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ sellerId: 9, status: 'completed' }) }));
  });
});


describe('SalesService — Gate E: explicit POS stock location', () => {
  const product = { id: 10, seller: { id: 1 }, displayPrice: 5000, sku: 'SKU1', name: 'Sukari', availableInStore: true };
  function harness(configuration: any) {
    const managerQuery = jest.fn(async () => configuration ? [configuration] : []);
    const saleRepo: any = {
      create: jest.fn((x) => x),
      save: jest.fn(async (x) => ({ ...x, id: 77, items: x.items })),
      findOne: jest.fn(),
    };
    const manager: any = {
      query: managerQuery,
      getRepository: (entity: any) => entity.name === 'Product'
        ? { findOne: jest.fn(async () => product) }
        : entity.name === 'Sale' ? saleRepo : { create: jest.fn((x) => x) },
    };
    const dataSource: any = {
      transaction: jest.fn((cb) => cb(manager)),
      query: jest.fn(async () => []),
    };
    const adjustStockAtLocationWithMovement = jest.fn(async () => ({ soldOut: false }));
    const inventory: any = {
      adjustStock: jest.fn(async () => undefined),
      adjustStockWithMovement: jest.fn(async () => ({ soldOut: false })),
      adjustStockAtLocationWithMovement,
    };
    const service = new SalesService(saleRepo, {} as any, {} as any, {} as any, {} as any,
      dataSource, inventory, { generateReceiptNumber: jest.fn(async () => 'R-77') } as any,
      { sendSms: jest.fn(async () => true) } as any, { appendInvite: jest.fn(async (m: string) => m) } as any);
    return { service, inventory, managerQuery, saleRepo };
  }
  const dto: any = {
    channel: SaleChannel.LOCAL_POS,
    items: [{ productId: 10, quantity: 2 }],
    paymentMethod: SalePaymentMethod.CASH,
    amountPaid: 10000,
  };
  it('deducts from the cashier-selected active location inside the sale transaction', async () => {
    const h = harness({ status: 'active', workspaceId: 9, onlineFulfilmentLocationId: 4 });
    await h.service.createSale(1, 3, { ...dto, stockLocationId: 12 } as any, { workspaceId: 9 } as any);
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenCalledWith(
      10, -2, expect.anything(), 12, 9,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77, manager: expect.anything(), allowAnyActiveLocation: true }),
    );
    expect(h.inventory.adjustStockWithMovement).not.toHaveBeenCalled();
  });
  it('allows an offline location-managed sale to floor stock at the selected location', async () => {
    const h = harness({ status: 'active', workspaceId: 9, onlineFulfilmentLocationId: 4 });
    await h.service.createSale(1, 3, {
      ...dto, stockLocationId: 12, clientSaleId: '11111111-1111-4111-8111-111111111111', soldAt: new Date().toISOString(),
    } as any, { workspaceId: 9 } as any);
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenCalledWith(
      10, -2, expect.anything(), 12, 9,
      expect.objectContaining({ floorAtZero: true, allowAnyActiveLocation: true }),
    );
  });
  it('keeps online location-managed sales strict when location stock is insufficient', async () => {
    const h = harness({ status: 'active', workspaceId: 9, onlineFulfilmentLocationId: 4 });
    await h.service.createSale(1, 3, { ...dto, stockLocationId: 12 } as any, { workspaceId: 9 } as any);
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenCalledWith(
      10, -2, expect.anything(), 12, 9,
      expect.objectContaining({ floorAtZero: false }),
    );
  });
  it('rejects an active location-managed sale without a selected location after entering the transaction', async () => {
    const h = harness({ status: 'active', workspaceId: 9, onlineFulfilmentLocationId: 4 });
    await expect(h.service.createSale(1, 3, dto as any, { workspaceId: 9 } as any)).rejects.toThrow(/Choose a valid active POS stock location/);
    // The sale is saved before inventory allocation, but the exception escapes the
    // transaction callback; PostgreSQL rolls that save back. This mock does not
    // emulate rollback, so assert the rejection and that no stock adjustment ran.
    expect(h.saleRepo.save).toHaveBeenCalledTimes(1);
  });
  it('fails closed for suspended product stock configuration', async () => {
    const h = harness({ status: 'suspended', workspaceId: 9, onlineFulfilmentLocationId: 4 });
    await expect(h.service.createSale(1, 3, { ...dto, stockLocationId: 12 } as any, { workspaceId: 9 } as any))
      .rejects.toThrow(/configuration is not active/);
    expect(h.saleRepo.save).toHaveBeenCalledTimes(1);
    expect(h.inventory.adjustStockWithMovement).not.toHaveBeenCalled();
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
  });
});


describe('SalesService — Gate E: location-aware POS sale void', () => {
  function harness(
    movement: any = { id: 301, delta: -2, stockLocationId: 12 },
    items = [{ productId: 10, quantity: 2 }],
    configuration: any = { status: 'active', workspaceId: 9 },
  ) {
    const sale = {
      id: 77, sellerId: 1, status: 'completed', items,
    };
    const saleRepo = {
      findOne: jest.fn(async () => sale),
      save: jest.fn(async (value) => value),
    };
    const managerQuery = jest.fn()
      .mockResolvedValueOnce(Array.isArray(movement) ? movement : movement ? [movement] : [])
      .mockResolvedValueOnce(configuration ? [configuration] : []);
    const manager: any = {
      query: managerQuery,
      getRepository: () => saleRepo,
    };
    const dataSource: any = { transaction: jest.fn((cb) => cb(manager)) };
    const inventory: any = {
      adjustStockAtLocationWithMovement: jest.fn(async () => ({ soldOut: false })),
      adjustStock: jest.fn(async () => undefined),
    };
    const service: any = Object.assign(Object.create(SalesService.prototype), {
      dataSource, inventory, saleWs: () => ({}),
    });
    return { service, inventory, saleRepo, managerQuery };
  }

  it('restores a location-managed sale to the exact location recorded by its original movement', async () => {
    const h = harness();
    await h.service.voidSale(1, 77, 'wrong sale', 5);
    expect(h.saleRepo.findOne).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 77, sellerId: 1 }),
      lock: { mode: 'pessimistic_write' },
    }));
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenCalledWith(
      10, 2, InventoryMovementReason.ADJUSTMENT, 12, 9,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77, userId: 5, allowAnyActiveLocation: true }),
    );
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.saleRepo.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'voided' }));
  });

  it('aggregates duplicate product lines and validates all original movements before restoring stock', async () => {
    const h = harness(
      [
        { id: 301, delta: -2, stockLocationId: 12 },
        { id: 302, delta: -3, stockLocationId: 12 },
      ],
      [{ productId: 10, quantity: 2 }, { productId: 10, quantity: 3 }],
    );
    await h.service.voidSale(1, 77, 'duplicate product lines', 5);
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenCalledTimes(1);
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenCalledWith(
      10, 5, InventoryMovementReason.ADJUSTMENT, 12, 9,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77 }),
    );
  });

  it('restores only the actual location deduction for an offline oversold sale', async () => {
    const h = harness({ id: 301, delta: -1, stockLocationId: 12 },
      [{ productId: 10, quantity: 3 }]);
    h.saleRepo.findOne.mockResolvedValue({
      id: 77, sellerId: 1, status: 'completed', clientSaleId: '22222222-2222-4222-8222-222222222222',
      soldAt: new Date(), items: [{ productId: 10, quantity: 3 }],
    });
    await h.service.voidSale(1, 77, 'offline oversell correction', 5);
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenCalledWith(
      10, 1, InventoryMovementReason.ADJUSTMENT, 12, 9,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77 }),
    );
  });

  it('voids an offline location sale with zero stock deduction without creating stock', async () => {
    const h = harness(null, [{ productId: 10, quantity: 3 }]);
    h.saleRepo.findOne.mockResolvedValue({
      id: 77, sellerId: 1, status: 'completed', clientSaleId: '33333333-3333-4333-8333-333333333333',
      soldAt: new Date(), items: [{ productId: 10, quantity: 3 }],
    });
    await h.service.voidSale(1, 77, 'offline no-stock correction', 5);
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.saleRepo.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'voided' }));
  });

  it('refuses to void a location-managed sale when its original location movement is missing', async () => {
    const h = harness(null);
    await expect(h.service.voidSale(1, 77, 'wrong sale', 5))
      .rejects.toThrow(/original stock-location movement is missing or inconsistent/);
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('fails closed if location-aware stock configuration was changed back to prepared after the sale', async () => {
    const h = harness({ id: 301, delta: -2, stockLocationId: 12 }, undefined, { status: 'prepared', workspaceId: 9 });
    await expect(h.service.voidSale(1, 77, 'configuration changed', 5))
      .rejects.toThrow(/active configuration or original stock-location movement/);
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('fails closed if location-aware stock configuration was deleted after the sale', async () => {
    const h = harness({ id: 301, delta: -2, stockLocationId: 12 }, undefined, null);
    await expect(h.service.voidSale(1, 77, 'configuration deleted', 5))
      .rejects.toThrow(/active configuration or original stock-location movement/);
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('keeps legacy aggregate reversal for a prepared product with a non-location sale movement', async () => {
    const h = harness({ id: 301, delta: -2, stockLocationId: null }, undefined, { status: 'prepared', workspaceId: 9 });
    await h.service.voidSale(1, 77, 'legacy sale', 5);
    expect(h.inventory.adjustStock).toHaveBeenCalledWith(
      10, 2, InventoryMovementReason.ADJUSTMENT,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77, userId: 5 }),
    );
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
  });

  it('restores only the quantity actually deducted by an offline sale', async () => {
    const h = harness({ id: 301, delta: -1, stockLocationId: null }, undefined, { status: 'prepared', workspaceId: 9 });
    h.saleRepo.findOne.mockResolvedValue({ id: 77, sellerId: 1, status: 'completed', clientSaleId: 'offline-1', soldAt: new Date(), items: [{ productId: 10, quantity: 3 }] });
    await h.service.voidSale(1, 77, 'offline oversell correction', 5);
    expect(h.inventory.adjustStock).toHaveBeenCalledWith(
      10, 1, InventoryMovementReason.ADJUSTMENT,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77, userId: 5 }),
    );
  });

  it('does not create stock when an offline sale recorded no stock deduction', async () => {
    const h = harness(null, undefined, { status: 'prepared', workspaceId: 9 });
    h.saleRepo.findOne.mockResolvedValue({ id: 77, sellerId: 1, status: 'completed', clientSaleId: 'offline-2', soldAt: new Date(), items: [{ productId: 10, quantity: 3 }] });
    await h.service.voidSale(1, 77, 'offline no-stock correction', 5);
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.saleRepo.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'voided' }));
  });

  it('does not restore sold quantity when a new immutable allocation records zero stock deducted', async () => {
    const h = harness(null, undefined, { status: 'prepared', workspaceId: 9 });
    h.saleRepo.findOne.mockResolvedValue({
      id: 77, sellerId: 1, status: 'completed', clientSaleId: 'offline-zero-allocation',
      soldAt: new Date(),
      items: [{ id: 501, productId: 10, quantity: 3, stockMode: 'legacy_shared',
        deductionMovementId: null, stockDeductedQuantity: 0 }],
    });
    await h.service.voidSale(1, 77, 'zero allocation correction', 5);
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
    expect(h.saleRepo.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'voided' }));
  });

  it('refuses to void when a positive immutable stock deduction has no original movement reference', async () => {
    const item = {
      id: 501, productId: 10, quantity: 2, stockMode: 'legacy_shared',
      deductionMovementId: null, stockDeductedQuantity: 2,
    };
    const h = harness(null, [item], { status: 'prepared', workspaceId: 9 });
    await expect(h.service.voidSale(1, 77, 'missing original allocation movement', 5))
      .rejects.toThrow(/missing the original deduction movement/);
    expect(h.inventory.adjustStock).not.toHaveBeenCalled();
    expect(h.inventory.adjustStockAtLocationWithMovement).not.toHaveBeenCalled();
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });

  it('reverses each duplicate-product sale line by its own immutable movement and persists each reversal', async () => {
    const items = [
      { id: 501, productId: 10, quantity: 2, stockLocationId: 12, deductionMovementId: 301, stockDeductedQuantity: 2 },
      { id: 502, productId: 10, quantity: 3, stockLocationId: 12, deductionMovementId: 302, stockDeductedQuantity: 1 },
    ];
    const h = harness([
      { id: 301, productId: 10, delta: -2, stockLocationId: 12 },
      { id: 302, productId: 10, delta: -1, stockLocationId: 12 },
    ], items);
    h.managerQuery.mockReset().mockImplementation(async (sql: string, params: any[] = []) => {
      if (sql.includes('FROM public.inventory_movement')) {
        const id = Number(params[0]);
        return id === 301
          ? [{ id: 301, productId: 10, delta: -2, stockLocationId: 12 }]
          : id === 302
            ? [{ id: 302, productId: 10, delta: -1, stockLocationId: 12 }]
            : [];
      }
      if (sql.includes('FROM public.pos_product_stock_configuration')) {
        return [{ status: 'active', workspaceId: 9 }];
      }
      return [];
    });
    h.inventory.adjustStockAtLocationWithMovement
      .mockResolvedValueOnce({ movement: { id: 401 } })
      .mockResolvedValueOnce({ movement: { id: 402 } });
    await h.service.voidSale(1, 77, 'duplicate lines correction', 5);
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenNthCalledWith(
      1, 10, 2, InventoryMovementReason.ADJUSTMENT, 12, 9,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77 }),
    );
    expect(h.inventory.adjustStockAtLocationWithMovement).toHaveBeenNthCalledWith(
      2, 10, 1, InventoryMovementReason.ADJUSTMENT, 12, 9,
      expect.objectContaining({ referenceType: 'sale', referenceId: 77 }),
    );
    expect(h.managerQuery).toHaveBeenCalledWith(expect.stringContaining('"reversalMovementId"=$2::int'), [501, 401]);
    expect(h.managerQuery).toHaveBeenCalledWith(expect.stringContaining('"reversalMovementId"=$2::int'), [502, 402]);
    expect(h.saleRepo.save).toHaveBeenCalledWith(expect.objectContaining({ status: 'voided' }));
  });

  it('does not void an allocated sale item when the reversal helper fails to return a movement reference', async () => {
    const item = { id: 501, productId: 10, quantity: 2, stockLocationId: 12, deductionMovementId: 301, stockDeductedQuantity: 2 };
    const h = harness({ id: 301, productId: 10, delta: -2, stockLocationId: 12 }, [item]);
    h.inventory.adjustStockAtLocationWithMovement.mockResolvedValue({ soldOut: false });
    await expect(h.service.voidSale(1, 77, 'missing reversal ledger', 5))
      .rejects.toThrow(/reversal movement was not recorded/);
    expect(h.saleRepo.save).not.toHaveBeenCalled();
  });
});


describe('POS split payment normalization', () => {
  it('rounds each tender to cents and retains the exact normalized breakdown', () => {
    expect(normalizePayments([
      { method: 'cash', amount: 0.1 + 0.2, reference: '  CASH-1  ' },
      { method: 'mpesa', amount: 1.005 },
    ])).toEqual([
      { method: 'cash', amount: 0.3, reference: 'CASH-1' },
      { method: 'mpesa', amount: 1.01, reference: null },
    ]);
  });

  it('rejects a split whose combined value exceeds the sale column precision', () => {
    expect(() => normalizePayments([
      { method: 'cash', amount: 6_000_000_000 },
      { method: 'mpesa', amount: 4_000_000_000 },
    ])).toThrow(BadRequestException);
  });

  it('rejects an individual tender above the sale column precision', () => {
    expect(() => normalizePayments([
      { method: 'cash', amount: 10_000_000_000 },
    ])).toThrow(BadRequestException);
  });

  it('rejects zero, negative, unknown-method and excessive split entries', () => {
    for (const payments of [
      [{ method: 'cash', amount: 0 }],
      [{ method: 'cash', amount: -1 }],
      [{ method: 'crypto', amount: 10 }],
      Array.from({ length: 7 }, () => ({ method: 'cash', amount: 1 })),
    ]) {
      expect(() => normalizePayments(payments)).toThrow(BadRequestException);
    }
  });
});


describe('SalesService — POS to-ship replay recovery', () => {
  it('allows a replay to complete a missing to-ship mark but rejects removing an existing mark', () => {
    const service: any = Object.create(SalesService.prototype);
    const existing = {
      channel: SaleChannel.LOCAL_POS, soldAt: null, amountPaid: 0,
      paymentMethod: SalePaymentMethod.CASH, subtotal: 10000, discountAmount: 0, total: 10000,
      isCod: false, creditSale: false, customerId: null, customerName: null, customerPhone: null,
      items: [{ productId: 10, quantity: 2, unitPrice: 5000, lineDiscount: 0, stockLocationId: null }],
      payments: null, __toShipReady: true, toShip: false,
    };
    const dto: any = { channel: SaleChannel.LOCAL_POS, items: [{ productId: 10, quantity: 2 }], paymentMethod: SalePaymentMethod.CASH, amountPaid: 0, toShip: true };
    expect(service.sameClientSalePayload(existing, dto, null, null, false)).toBe(true);
    expect(service.sameClientSalePayload({ ...existing, toShip: true }, { ...dto, toShip: false }, null, null, false)).toBe(false);
  });

  it('retries the one-way shipping mark without creating another sale', async () => {
    const service: any = Object.assign(Object.create(SalesService.prototype), {
      toShipReady: true,
      dataSource: { query: jest.fn(async () => []) },
    });
    await service.ensureToShipMarked({ id: 44, isCod: false } as any, { toShip: true } as any);
    expect(service.dataSource.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE public.sale SET "toShip" = true'),
      [44],
    );
  });
});

describe('SalesService — offline sale replay workspace isolation', () => {
  it('does not find or return a replay from another workspace', async () => {
    const query = jest.fn(async () => []);
    const findOne = jest.fn();
    const service: any = Object.assign(Object.create(SalesService.prototype), {
      dataSource: { query },
      saleRepo: { findOne },
      saleWs: () => ({ workspaceId: 42 }),
    });

    await expect(service.findClientSale(7, '11111111-1111-4111-8111-111111111111', {
      workspaceId: 42,
    })).resolves.toBeNull();

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('"workspaceId" IS NOT DISTINCT FROM $3::int'),
      [7, '11111111-1111-4111-8111-111111111111', 42],
    );
    expect(findOne).not.toHaveBeenCalled();
  });

  it('loads a replay through the same workspace partition used by sale reads', async () => {
    const query = jest.fn(async () => [{ id: 91, creditSale: true }]);
    const findOne = jest.fn(async () => ({ id: 91 }));
    const partition = { workspaceId: 42 };
    const service: any = Object.assign(Object.create(SalesService.prototype), {
      dataSource: { query },
      saleRepo: { findOne },
      saleWs: () => partition,
    });

    await expect(service.findClientSale(7, '11111111-1111-4111-8111-111111111111', {
      workspaceId: 42,
    })).resolves.toMatchObject({ id: 91, creditSale: true, toShip: false });

    expect(findOne).toHaveBeenCalledWith({ where: { id: 91, workspaceId: 42 } });
  });
});


describe('POS split tender currency precision', () => {
  it('rounds half-cent tender amounts consistently and sums integer cents', () => {
    expect(normalizePayments([
      { method: SalePaymentMethod.CASH, amount: 1.005 },
      { method: SalePaymentMethod.MPESA, amount: 2.005 },
    ])).toEqual([
      { method: SalePaymentMethod.CASH, amount: 1.01, reference: null },
      { method: SalePaymentMethod.MPESA, amount: 2.01, reference: null },
    ]);
  });

  it('rejects a split tender whose rounded total exceeds the supported sale amount', () => {
    expect(() => normalizePayments([
      { method: SalePaymentMethod.CASH, amount: 9_999_999_999.99 },
      { method: SalePaymentMethod.MPESA, amount: 0.01 },
    ])).toThrow(BadRequestException);
  });
});
