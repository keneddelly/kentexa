import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { OrderReturnsService } from './order-returns.service';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { OrderReturnDisposition } from './entities/order-return.entity';

describe('OrderReturnsService safety gates', () => {
  const dataSource: any = { transaction: jest.fn() };
  let service: OrderReturnsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OrderReturnsService(dataSource);
  });

  it('rejects malformed idempotency keys before opening a transaction', async () => {
    await expect(service.requestReturn(10, 20, 'not-a-uuid', 'Damaged item'))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects unknown inspection dispositions before opening a transaction', async () => {
    await expect(service.inspectReturn(
      1, 2, 2, 'sellable-but-unknown' as OrderReturnDisposition, 'Looks good',
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('does not let an agent advance a return without a verified return-custody assignment', async () => {
    await expect(service.markInTransit(1, 2, { roleType: AccountRoleType.AGENT } as any, 'evidence-ref-123'))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });


  it('rejects return requests from a user who does not own the order', async () => {
    const manager = { query: jest.fn().mockResolvedValueOnce([{
      id: 10, buyerId: 999, sellerId: 30, productId: 40, quantity: 1, status: 'delivered',
    }]) };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.requestReturn(
      10, 20, '123e4567-e89b-42d3-a456-426614174000', 'Damaged item',
    )).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects return requests before an order is delivered', async () => {
    const manager = { query: jest.fn().mockResolvedValueOnce([{
      id: 10, buyerId: 20, sellerId: 30, productId: 40, quantity: 1, status: 'in_transit',
    }]) };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.requestReturn(
      10, 20, '123e4567-e89b-42d3-a456-426614174000', 'Damaged item',
    )).rejects.toBeInstanceOf(BadRequestException);
  });


  it('posts a returned sellable item to its original POS location and records a RETURN movement atomically', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 7, status: 'received', sellerId: 30, orderId: 10 }])
        .mockResolvedValueOnce([{ id: 8, productId: 40, quantity: 1, originalStockLocationId: 5, disposition: 'pending' }])
        .mockResolvedValueOnce([{ productId: 40, stockMode: 'location_managed', stockLocationId: 5, quantity: 1 }])
        .mockResolvedValueOnce([{ id: 40, stock: 9 }])
        .mockResolvedValueOnce([{ id: 50, quantity: 2 }])
        .mockResolvedValueOnce([{ quantity: 3 }])
        .mockResolvedValueOnce([{ stock: 10 }])
        .mockResolvedValueOnce([{ id: 90 }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 7, status: 'inspected' }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.inspectReturn(7, 30, 30, OrderReturnDisposition.RESTOCK, 'Seal intact');
    const movementCall = manager.query.mock.calls.find((call: any[]) =>
      String(call[0]).includes('INSERT INTO public.inventory_movement'));
    expect(movementCall).toBeDefined();
    expect(movementCall[0]).toContain("'return','order_return'");
    expect(movementCall[1]).toEqual([40, 1, 7, 5, 3, 10, 'Return #7 inspected and restocked', 30]);
    expect(manager.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes('UPDATE public.pos_stock_balance'))).toBe(true);
  });

  it('blocks a legacy return restock after its product becomes location-managed', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 7, status: 'received', sellerId: 30, orderId: 10 }])
        .mockResolvedValueOnce([{ id: 8, productId: 40, quantity: 1, originalStockLocationId: null, disposition: 'pending' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 40, stock: 9 }])
        .mockResolvedValueOnce([{ status: 'active' }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.inspectReturn(7, 30, 30, OrderReturnDisposition.RESTOCK, 'Legacy order'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(manager.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes('UPDATE public.product SET stock'))).toBe(false);
  });

  it('records quarantine without changing sellable inventory', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 7, status: 'received', sellerId: 30, orderId: 10 }])
        .mockResolvedValueOnce([{ id: 8, productId: 40, quantity: 1, disposition: 'pending' }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 7, status: 'inspected' }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.inspectReturn(7, 30, 30, OrderReturnDisposition.QUARANTINE, 'Damaged packaging');
    expect(manager.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes('INSERT INTO public.inventory_movement'))).toBe(false);
    expect(manager.query.mock.calls.some((call: any[]) =>
      String(call[0]).includes('UPDATE public.product SET stock'))).toBe(false);
  });

  it('persists a rejected review decision so closing a rejection does not consume returnable quantity', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 7, status: 'requested', orderId: 10 }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 7, status: 'rejected', reviewApproved: false }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.reviewReturn(
      7, 99, { roleType: AccountRoleType.ADMIN } as any, false, 'Not eligible',
    );
    const update = manager.query.mock.calls.find((call: any[]) =>
      String(call[0]).includes('"reviewApproved"=$5'));
    expect(update).toBeDefined();
    expect(update[1]).toEqual([7, 'rejected', 99, 'Not eligible', false]);
  });

  it('requires an active admin or manager role for return approval', async () => {
    await expect(service.reviewReturn(
      1, 2, { roleType: AccountRoleType.SELLER } as any, true,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });
});
