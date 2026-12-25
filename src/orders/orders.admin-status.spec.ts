import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { AccountRoleType } from '../role-context/entities/account-role.entity';

describe('OrdersService.adminChangeStatus', () => {
  const admin = { roleType: AccountRoleType.ADMIN } as any;

  function build() {
    const order = { id: 12, status: 'preparing' };
    const repo = {
      findOne: jest.fn().mockResolvedValue(order),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };
    const service: any = Object.create(OrdersService.prototype);
    service.repo = repo;
    return { service: service as OrdersService, repo };
  }

  it('rejects direct cancellation so stock reversal cannot be bypassed', async () => {
    const { service, repo } = build();
    await expect(service.adminChangeStatus(12, 'cancelled', admin))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rejects whitespace/case variants of cancelled', async () => {
    const { service, repo } = build();
    await expect(service.adminChangeStatus(12, ' CANCELLED ', admin))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('continues to allow non-cancellation status changes', async () => {
    const { service, repo } = build();
    await expect(service.adminChangeStatus(12, 'confirmed', admin))
      .resolves.toEqual({ message: 'Order #12 status changed to confirmed' });
    expect(repo.update).toHaveBeenCalledWith(12, { status: 'confirmed' });
    expect(repo.update).toHaveBeenCalledWith(12, { escrowStatus: 'release_requested' });
  });

  it('rejects callers without admin or manager role', async () => {
    const { service, repo } = build();
    await expect(service.adminChangeStatus(12, 'confirmed', { roleType: AccountRoleType.SELLER } as any))
      .rejects.toThrow('Admin only');
    expect(repo.findOne).not.toHaveBeenCalled();
  });
});
