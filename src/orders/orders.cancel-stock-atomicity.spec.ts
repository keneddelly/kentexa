import { OrdersService } from './orders.service';
import { AccountRoleType } from '../role-context/entities/account-role.entity';

describe('OrdersService cancellation stock atomicity for pre-allocation orders', () => {
  const buyer = { id: 7 } as any;
  const admin = { id: 1 } as any;
  const adminContext = { roleType: AccountRoleType.ADMIN } as any;

  function build(orderStatus = 'pending_payment') {
    const order = {
      id: 91, status: orderStatus, buyerId: 7, productId: 44,
      quantity: 3, sellerId: null, paymentMethod: 'cod',
      paymentStatus: 'pending',
    };
    const writes: string[] = [];
    const manager: any = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM public."order"')) return [order];
        if (sql.includes('FROM public.parcel WHERE')) return [];
        if (sql.includes('FROM public.pos_stock_allocation')) return [];
        writes.push(sql.replace(/\\s+/g, ' ').trim());
        return [];
      }),
    };
    const decreaseStock = jest.fn(async () => undefined);
    const service: any = Object.create(OrdersService.prototype);
    service.repo = { manager: { transaction: async (fn: any) => fn(manager) } };
    service.productsService = { decreaseStock };
    service.reverseOrderStockAllocation = jest.fn().mockResolvedValue(false);
    service.commerceProfiles = { findForUserByType: jest.fn() };
    service.activityEvents = { record: jest.fn() };
    return { service: service as OrdersService, manager, writes, decreaseStock };
  }

  it('buyer cancellation restores legacy stock inside the order transaction', async () => {
    const t = build();
    await t.service.cancel(91, buyer);
    expect(t.decreaseStock).toHaveBeenCalledWith(44, -3, expect.anything(), expect.objectContaining({
      referenceType: 'order', referenceId: 91, manager: t.manager,
    }));
    expect(t.writes.some((sql) => sql.includes(`UPDATE public."order" SET status = 'cancelled'`))).toBe(true);
  });

  it('buyer cancellation does not mark the order cancelled when legacy stock restoration fails', async () => {
    const t = build();
    t.decreaseStock.mockRejectedValueOnce(new Error('inventory write failed'));
    await expect(t.service.cancel(91, buyer)).rejects.toThrow('inventory write failed');
    expect(t.writes.some((sql) => sql.includes(`UPDATE public."order" SET status = 'cancelled'`))).toBe(false);
  });

  it('admin cancellation restores legacy stock inside the order transaction', async () => {
    const t = build('preparing');
    await t.service.adminCancel(91, admin, 'customer request', adminContext);
    expect(t.decreaseStock).toHaveBeenCalledWith(44, -3, expect.anything(), expect.objectContaining({
      referenceType: 'order', referenceId: 91, manager: t.manager,
    }));
    expect(t.writes.some((sql) => sql.includes(`UPDATE public."order" SET status = 'cancelled'`))).toBe(true);
  });

  it('admin cancellation does not mark the order cancelled when legacy stock restoration fails', async () => {
    const t = build('preparing');
    t.decreaseStock.mockRejectedValueOnce(new Error('inventory write failed'));
    await expect(t.service.adminCancel(91, admin, 'customer request', adminContext))
      .rejects.toThrow('inventory write failed');
    expect(t.writes.some((sql) => sql.includes(`UPDATE public."order" SET status = 'cancelled'`))).toBe(false);
  });
});
