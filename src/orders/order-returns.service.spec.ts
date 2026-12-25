import { BadRequestException, ForbiddenException } from '@nestjs/common';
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

  it('does not allow a seller to classify an item as sellable before location-aware stock posting exists', async () => {
    await expect(service.inspectReturn(
      1, 2, 2, OrderReturnDisposition.RESTOCK, 'Looks good',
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

  it('requires an active admin or manager role for return approval', async () => {
    await expect(service.reviewReturn(
      1, 2, { roleType: AccountRoleType.SELLER } as any, true,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });
});
