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
    await expect(service.markInTransit(1, 2, { roleType: AccountRoleType.AGENT } as any))
      .rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('requires an active admin or manager role for return approval', async () => {
    await expect(service.reviewReturn(
      1, 2, { roleType: AccountRoleType.SELLER } as any, true,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });
});
