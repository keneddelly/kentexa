import { SuperAgentsService } from './super-agents.service';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { SuperAgentStatus } from './entities/super-agent.entity';

describe('Super Agent dashboard active office context', () => {
  const user: any = { id: 41 };
  const office = (id: number) => ({
    id, userId: user.id, status: SuperAgentStatus.ACTIVE, workspaceId: 8,
    city: 'Dar es Salaam', businessName: 'Office ' + id, agentCode: 'SA-' + id,
    commissionRate: 10, pendingEarnings: 0, rating: 5,
    freeOrdersGranted: 20, freeOrdersUsed: 0, paidOrders: 0,
    platformFeePerOrder: 500, totalPlatformFeesCharged: 0,
    totalPlatformFeesWaived: 0, outstandingBalance: 0,
    billingThreshold: 50000, codCashHeld: 0,
  });

  function setup(selected: any) {
    const service: any = Object.create(SuperAgentsService.prototype);
    service.superAgentRepo = {
      findOne: jest.fn().mockResolvedValue(selected),
      find: jest.fn().mockResolvedValue([office(1), office(2)]),
    };
    service.parcelRepo = { find: jest.fn().mockResolvedValue([]) };
    service.officeToday = jest.fn().mockResolvedValue({ received: 0, dispatched: 0 });
    return service;
  }

  it('returns a paginated COD queue scoped to the exact active receiving office', async () => {
    const selected = office(2);
    const service: any = Object.create(SuperAgentsService.prototype);
    service.superAgentRepo = { findOne: jest.fn().mockResolvedValue(selected) };
    const query: any = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoin: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      skip: jest.fn().mockReturnThis(),
      take: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[{ id: 7, trackingNumber: 'KTX-7' }], 61]),
    };
    service.parcelRepo = { createQueryBuilder: jest.fn().mockReturnValue(query) };
    const context: any = {
      userId: user.id, profileId: 2, roleType: AccountRoleType.SUPER_AGENT, workspaceId: 8,
    };

    const result = await service.getCodRecipientPickupQueue(user, context, 25, 50);

    expect(service.superAgentRepo.findOne).toHaveBeenCalledWith({
      where: { id: 2, userId: user.id, status: SuperAgentStatus.ACTIVE },
    });
    expect(query.where).toHaveBeenCalledWith('destinationOffice.id = :hubId', { hubId: 2 });
    expect(query.take).toHaveBeenCalledWith(25);
    expect(query.skip).toHaveBeenCalledWith(50);
    expect(result).toMatchObject({ total: 61, limit: 25, offset: 50, hasMore: true });
    expect(result.items).toHaveLength(1);
  });

  it('does not query COD parcels when active office workspace does not match', async () => {
    const service: any = Object.create(SuperAgentsService.prototype);
    service.superAgentRepo = { findOne: jest.fn().mockResolvedValue(office(2)) };
    service.parcelRepo = { createQueryBuilder: jest.fn() };
    await expect(service.getCodRecipientPickupQueue(user, {
      userId: user.id, profileId: 2, roleType: AccountRoleType.SUPER_AGENT, workspaceId: 999,
    } as any)).rejects.toThrow('An active receiving hub is required');
    expect(service.parcelRepo.createQueryBuilder).not.toHaveBeenCalled();
  });

  it('loads the exact office selected by active RoleContext for multi-office users', async () => {
    const selected = office(2);
    const service = setup(selected);
    const context: any = {
      userId: user.id, profileId: 2, roleType: AccountRoleType.SUPER_AGENT, workspaceId: 8,
    };

    const result = await service.getDashboard(user, context);

    expect(service.superAgentRepo.findOne).toHaveBeenCalledWith({
      where: { id: 2, userId: user.id },
      relations: { workspace: { business: true } },
    });
    expect(service.superAgentRepo.find).not.toHaveBeenCalled();
    expect(result.agent.id).toBe(2);
  });

  it('loads TUMA candidates from the exact active office profile', async () => {
    const service: any = Object.create(SuperAgentsService.prototype);
    service.superAgentRepo = { findOne: jest.fn().mockResolvedValue(office(2)) };
    service.parcelRepo = { find: jest.fn().mockResolvedValue([]) };
    await service.getBulkShipmentCandidates(user, undefined, {
      userId: user.id, profileId: 2, roleType: AccountRoleType.SUPER_AGENT, workspaceId: 8,
    } as any);
    expect(service.superAgentRepo.findOne).toHaveBeenCalledWith({
      where: { id: 2, userId: user.id, status: SuperAgentStatus.ACTIVE },
    });
    expect(service.parcelRepo.find).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ superAgent: { id: 2 } }),
    }));
  });

  it('does not expose TUMA candidates across an office workspace boundary', async () => {
    const service: any = Object.create(SuperAgentsService.prototype);
    service.superAgentRepo = { findOne: jest.fn().mockResolvedValue(office(2)) };
    service.parcelRepo = { find: jest.fn() };
    await expect(service.getBulkShipmentCandidates(user, undefined, {
      userId: user.id, profileId: 2, roleType: AccountRoleType.SUPER_AGENT, workspaceId: 999,
    } as any)).rejects.toThrow('Active Super Agent profile not found');
    expect(service.parcelRepo.find).not.toHaveBeenCalled();
  });

  it('loads the office profile endpoint from the exact active office context', async () => {
    const selected = office(2);
    const service: any = Object.create(SuperAgentsService.prototype);
    service.superAgentRepo = { findOne: jest.fn().mockResolvedValue(selected) };
    const result = await service.getMyProfile(user, {
      userId: user.id, profileId: 2, roleType: AccountRoleType.SUPER_AGENT, workspaceId: 8,
    } as any);
    expect(result.id).toBe(2);
    expect(service.superAgentRepo.findOne).toHaveBeenCalledWith({
      where: { id: 2, userId: user.id },
      relations: { workspace: { business: true } },
    });
  });

  it('does not return office data when the active workspace does not match', async () => {
    const service = setup(office(2));
    const context: any = {
      userId: user.id, profileId: 2, roleType: AccountRoleType.SUPER_AGENT, workspaceId: 99,
    };

    const result = await service.getDashboard(user, context);

    expect(result).toMatchObject({ activeRoleRequired: true });
    expect(service.parcelRepo.find).not.toHaveBeenCalled();
  });

  it('requires explicit active office selection when multiple profiles exist without an office role', async () => {
    const service = setup(null);

    const result = await service.getDashboard(user, {
      userId: user.id, roleType: AccountRoleType.BUYER,
    } as any);

    expect(result).toMatchObject({ status: 'active_role_required', activeRoleRequired: true });
    expect(service.superAgentRepo.find).toHaveBeenCalledTimes(1);
    expect(service.parcelRepo.find).not.toHaveBeenCalled();
  });
});
