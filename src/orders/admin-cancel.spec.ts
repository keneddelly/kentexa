import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { AccountRoleType } from '../role-context/entities/account-role.entity';

// Owner 2026-10-25: admin must be able to remove orders (the old button used the
// buyer's cancel, which accepts unpaid orders only). Cancelled, never erased.
describe('OrdersService.adminCancel', () => {
  const admin = { roleType: AccountRoleType.ADMIN } as any;
  function build(order: any, parcels: any[] = []) {
    const writes: string[] = [];
    const m = { query: jest.fn(async (sql: string) => {
      if (sql.includes('FROM public."order"')) return order ? [order] : [];
      if (sql.includes('FROM public.parcel WHERE')) return parcels;
      if (sql.includes('FROM public.pos_stock_allocation')) return [];
      writes.push(sql.replace(/\s+/g, ' ').trim());
      return [];
    }) };
    const svc: any = Object.create(OrdersService.prototype);
    svc.repo = { manager: { transaction: async (fn: any) => fn(m) } };
    svc.productsService = { decreaseStock: jest.fn(async () => undefined) };
    svc.activityEvents = { record: jest.fn() };
    return { svc: svc as OrdersService, writes, m, raw: svc };
  }
  const order = (extra: any = {}) => ({ id: 9, status: 'preparing', paymentMethod: 'cod', paymentStatus: 'pending', productId: 4, quantity: 2, sellerId: 5, ...extra });

  it('a pay-on-delivery order being prepared: cancelled, its waiting parcel leaves every list, stock back, reason kept', async () => {
    const t = build(order(), [{ id: 70, status: 'pending', shipmentId: 80 }]);
    const r = await t.svc.adminCancel(9, { id: 1 } as any, ' Oda ya majaribio ', admin);
    expect(r).toMatchObject({ orderId: 9, status: 'cancelled', replay: false });
    expect(t.writes.join(' | ')).toMatch(/UPDATE public."order" SET status = 'cancelled'/);
    expect(t.writes.join(' | ')).toMatch(/UPDATE public.shipment SET status = 'cancelled'/);
    expect(t.writes.join(' | ')).toMatch(/UPDATE public.parcel_pickup_task/);
    expect(t.raw.productsService.decreaseStock).toHaveBeenCalledWith(4, -2, expect.anything(), expect.objectContaining({ referenceId: 9 }));
    expect(t.raw.activityEvents.record).toHaveBeenCalledWith(expect.objectContaining({
      eventType: 'ORDER_CANCELLED', actorType: 'admin', metadata: expect.objectContaining({ reason: 'Oda ya majaribio', previousStatus: 'preparing' }),
    }));
  });

  it('twice: the second time changes nothing', async () => {
    const t = build(order({ status: 'cancelled' }));
    await expect(t.svc.adminCancel(9, { id: 1 } as any, 'tena', admin)).resolves.toMatchObject({ replay: true });
    expect(t.writes).toEqual([]);
    expect(t.raw.activityEvents.record).not.toHaveBeenCalled();
  });

  it('reverses a legacy-shared allocation exactly once inside the cancellation transaction', async () => {
    const allocation = {
      id: 22, productId: 4, stockMode: 'legacy_shared',
      stockLocationId: null, quantity: 2, status: 'active',
    };
    const update = jest.fn().mockResolvedValue({ affected: 1 });
    const manager: any = {
      query: jest.fn(async (sql: string) => sql.includes('FROM public.pos_stock_allocation')
        ? [allocation]
        : [{ productId: 4, delta: -2, referenceType: 'order', referenceId: 9, stockLocationId: null }]),
      getRepository: jest.fn(() => ({ update })),
    };
    const t = build(order());
    t.raw.productsService.decreaseStockWithMovement = jest.fn(async (_id, quantity, _reason, opts) => ({
      product: { id: 4 }, movement: { id: 81 }, soldOut: false,
    }));
    const reversed = await (t.raw as any).reverseOrderStockAllocation(manager, 9, 1);
    expect(reversed).toBe(true);
    expect(t.raw.productsService.decreaseStockWithMovement).toHaveBeenCalledWith(
      4, -2, expect.anything(), expect.objectContaining({ referenceType: 'order', referenceId: 9, manager }),
    );
    expect(update).toHaveBeenCalledWith(
      { id: 22, status: 'active' },
      expect.objectContaining({ status: 'reversed', reversalMovementId: 81, reversedAt: expect.any(Date) }),
    );
  });

  it('does not restore stock twice for an already reversed allocation', async () => {
    const manager: any = {
      query: jest.fn(async () => [{ id: 22, productId: 4, stockMode: 'legacy_shared', stockLocationId: null, quantity: 2, status: 'reversed' }]),
      getRepository: jest.fn(),
    };
    const t = build(order());
    t.raw.productsService.decreaseStockWithMovement = jest.fn();
    await expect((t.raw as any).reverseOrderStockAllocation(manager, 9, 1)).resolves.toBe(true);
    expect(t.raw.productsService.decreaseStockWithMovement).not.toHaveBeenCalled();
  });

  it('restores location-managed stock to the immutable original location, not the current outlet default', async () => {
    const allocation = {
      id: 22, productId: 4, stockMode: 'location_managed',
      stockLocationId: 20, quantity: 2, deductionMovementId: 70, status: 'active',
    };
    const calls: string[] = [];
    const update = jest.fn().mockResolvedValue({ affected: 1 });
    const manager: any = {
      query: jest.fn(async (sql: string) => {
        calls.push(sql);
        if (sql.includes('FROM public.pos_stock_allocation')) return [allocation];
        if (sql.includes('FROM public.inventory_movement')) return [{
          productId: 4, delta: -2, referenceType: 'order', referenceId: 9, stockLocationId: 20,
        }];
        if (sql.includes('FROM public.product')) return [{ id: 4, stock: 10 }];
        if (sql.includes('FROM public.pos_stock_balance')) return [{ id: 31, quantity: 5 }];
        if (sql.includes('UPDATE public.pos_stock_balance')) return [{ quantity: 7 }];
        if (sql.includes('UPDATE public.product')) return [{ stock: 12 }];
        if (sql.includes('INSERT INTO public.inventory_movement')) return [{ id: 82 }];
        return [];
      }),
      getRepository: jest.fn(() => ({ update })),
    };
    const t = build(order());
    const reversed = await (t.raw as any).reverseOrderStockAllocation(manager, 9, 1);
    expect(reversed).toBe(true);
    expect(calls.some((sql) => sql.includes('"stockLocationId" = $2'))).toBe(true);
    expect(calls.some((sql) => sql.includes('UPDATE public.pos_stock_balance'))).toBe(true);
    expect(calls.some((sql) => sql.includes('UPDATE public.product SET stock = stock + $2'))).toBe(true);
    expect(calls.some((sql) => sql.includes('INSERT INTO public.inventory_movement'))).toBe(true);
    expect(calls.some((sql) => /outlet|default/i.test(sql))).toBe(false);
    expect(update).toHaveBeenCalledWith(
      { id: 22, status: 'active' },
      expect.objectContaining({ status: 'reversed', reversalMovementId: 82, reversedAt: expect.any(Date) }),
    );
  });

  it('does not mark a location allocation reversed when its original balance is missing', async () => {
    const allocation = {
      id: 22, productId: 4, stockMode: 'location_managed',
      stockLocationId: 20, quantity: 2, deductionMovementId: 70, status: 'active',
    };
    const update = jest.fn();
    const manager: any = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM public.pos_stock_allocation')) return [allocation];
        if (sql.includes('FROM public.inventory_movement')) return [{
          productId: 4, delta: -2, referenceType: 'order', referenceId: 9, stockLocationId: 20,
        }];
        if (sql.includes('FROM public.product')) return [{ id: 4, stock: 10 }];
        if (sql.includes('FROM public.pos_stock_balance')) return [];
        return [];
      }),
      getRepository: jest.fn(() => ({ update })),
    };
    const t = build(order());
    await expect((t.raw as any).reverseOrderStockAllocation(manager, 9, 1))
      .rejects.toThrow('Original stock balance is missing');
    expect(update).not.toHaveBeenCalled();
  });

  it('does not reverse an allocation on replay of an order cancelled by another workflow', async () => {
    const t = build(order({ status: 'cancelled' }));
    t.raw.reverseOrderStockAllocation = jest.fn();
    await expect(t.svc.adminCancel(9, { id: 1 } as any, 'replay', admin))
      .resolves.toMatchObject({ replay: true });
    expect(t.raw.reverseOrderStockAllocation).not.toHaveBeenCalled();
    expect(t.raw.productsService.decreaseStock).not.toHaveBeenCalled();
  });

  it('does not commit admin cancellation when legacy stock restoration fails', async () => {
    const t = build(order());
    t.raw.productsService.decreaseStock.mockRejectedValueOnce(new Error('inventory write failed'));
    await expect(t.svc.adminCancel(9, { id: 1 } as any, 'inventory test', admin))
      .rejects.toThrow('inventory write failed');
    expect(t.writes.some((sql) => sql.includes(`UPDATE public."order" SET status = 'cancelled'`))).toBe(false);
  });

  it('refused: delivered, parcel already at an office, paid online, no reason, not admin', async () => {
    await expect(build(order({ status: 'delivered' })).svc.adminCancel(9, {} as any, 'sababu', admin)).rejects.toThrow('imeshafikishwa');
    await expect(build(order(), [{ id: 70, status: 'received_at_hub' }]).svc.adminCancel(9, {} as any, 'sababu', admin))
      .rejects.toThrow('umeshapokelewa ofisini');
    await expect(build(order({ paymentMethod: 'online', paymentStatus: 'paid' })).svc.adminCancel(9, {} as any, 'sababu', admin))
      .rejects.toThrow('Mrudishie pesa');
    await expect(build(order()).svc.adminCancel(9, {} as any, ' ', admin)).rejects.toBeInstanceOf(BadRequestException);
    await expect(build(order()).svc.adminCancel(9, {} as any, 'sababu', { roleType: AccountRoleType.SELLER } as any))
      .rejects.toBeInstanceOf(ForbiddenException);
  });
});


describe('OrdersService.adminChangeStatus cancellation guard', () => {
  const admin = { roleType: AccountRoleType.ADMIN } as any;
  function build() {
    const repo = {
      findOne: jest.fn().mockResolvedValue({ id: 12, status: 'preparing' }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const svc: any = Object.create(OrdersService.prototype);
    svc.repo = repo;
    return { svc: svc as OrdersService, repo };
  }

  it('rejects direct cancelled status changes', async () => {
    const t = build();
    await expect(t.svc.adminChangeStatus(12, 'cancelled', admin)).rejects.toBeInstanceOf(BadRequestException);
    expect(t.repo.update).not.toHaveBeenCalled();
  });

  it('rejects case and whitespace variants of cancelled', async () => {
    const t = build();
    await expect(t.svc.adminChangeStatus(12, ' CANCELLED ', admin)).rejects.toBeInstanceOf(BadRequestException);
    expect(t.repo.update).not.toHaveBeenCalled();
  });

  it('keeps ordinary administrative status changes working', async () => {
    const t = build();
    await expect(t.svc.adminChangeStatus(12, 'confirmed', admin))
      .resolves.toEqual({ message: 'Order #12 status changed to confirmed' });
    expect(t.repo.update).toHaveBeenCalledWith(12, { status: 'confirmed' });
  });
});
