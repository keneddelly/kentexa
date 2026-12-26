import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { OrderReturnsService } from './order-returns.service';
import { AccountRoleType } from '../role-context/entities/account-role.entity';
import { OrderReturnDisposition } from './entities/order-return.entity';

describe('OrderReturnsService safety gates', () => {
  const dataSource: any = { transaction: jest.fn(), query: jest.fn() };
  let service: OrderReturnsService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OrderReturnsService(dataSource);
  });

  it('allows only the assigned carrier profile to read return details', async () => {
    dataSource.query
      .mockResolvedValueOnce([{ buyerId: 21, sellerId: 30, isAssignedCarrier: true }])
      .mockResolvedValueOnce([{ id: 7, reverseAssignments: [] }]);
    await expect(service.getReturnForActor(
      7, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 44 } as any,
    )).resolves.toEqual({ id: 7, reverseAssignments: [] });
    expect(dataSource.query.mock.calls[0][1]).toEqual([7, 44]);
  });

  it('denies return detail access to an unassigned transport provider', async () => {
    dataSource.query.mockResolvedValueOnce([
      { buyerId: 21, sellerId: 30, isAssignedCarrier: false },
    ]);
    await expect(service.getReturnForActor(
      7, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 45 } as any,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.query).toHaveBeenCalledTimes(1);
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

  it('rejects free-text custody evidence instead of accepting an arbitrary reference', async () => {
    await expect(service.confirmSellerReceipt(
      1, 99, 99, 'evidence-ref-123',
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('rejects non-HTTPS or non-Cloudinary evidence URLs', async () => {
    for (const value of [
      'http://res.cloudinary.com/kentexa/image/upload/returns/proof.jpg',
      'https://example.com/returns/proof.jpg',
      'https://res.cloudinary.com.evil.example/kentexa/image/upload/returns/proof.jpg',
    ]) {
      await expect(service.confirmSellerReceipt(1, 99, 99, value)).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('requires uploaded evidence before a carrier can record collection', async () => {
    await expect(service.collectReverseReturn(
      8, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 44 } as any, '',
    )).rejects.toBeInstanceOf(BadRequestException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('blocks dispatch for agents until a verified reverse assignment exists', async () => {
    await expect(service.markInTransit(1, 2, { roleType: AccountRoleType.AGENT } as any, 'https://res.cloudinary.com/kentexa/image/upload/returns/proof-1.jpg'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('also blocks admin dispatch without a reverse assignment instead of treating a role as proof of movement', async () => {
    await expect(service.markInTransit(1, 99, { roleType: AccountRoleType.ADMIN } as any, 'https://res.cloudinary.com/kentexa/image/upload/returns/proof-2.jpg'))
      .rejects.toBeInstanceOf(ConflictException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });


  it('prevents a different transport-provider profile from accepting a reverse assignment', async () => {
    const manager = {
      query: jest.fn().mockResolvedValueOnce([{
        id: 8, returnId: 7, status: 'offered', providerId: 44,
      }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.respondReverseCarrierAssignment(
      8, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 45 } as any, true,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(manager.query).toHaveBeenCalledTimes(1);
  });

  it('requires an active transport-provider role before accepting a reverse assignment', async () => {
    await expect(service.respondReverseCarrierAssignment(
      8, 501, { roleType: AccountRoleType.SELLER, profileId: 44 } as any, true,
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  it('allows an admin to cancel an offered reverse assignment before collection', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 8, returnId: 7, status: 'offered', providerId: 44, hubId: 3 }])
        .mockResolvedValueOnce([{ id: 7, status: 'approved', buyerId: 21 }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.cancelReverseCarrierAssignment(
      8, 99, { roleType: AccountRoleType.ADMIN } as any, 'Provider unavailable',
    );
    expect(String(manager.query.mock.calls[2][0])).toContain("status='cancelled'");
    expect(manager.query.mock.calls[2][1]).toEqual([8, 99, 'Provider unavailable']);
    expect(manager.query.mock.calls[3][1]).toEqual([
      7, 'reverse_carrier_cancelled', 'reverse-cancel:8', 'buyer', 'transport', 99,
      AccountRoleType.ADMIN, 'Provider unavailable', null, 3, 8, 21, 44,
    ]);
  });

  it('does not allow cancellation after physical collection', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 8, returnId: 7, status: 'collected' }])
        .mockResolvedValueOnce([{ id: 7, status: 'in_transit' }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.cancelReverseCarrierAssignment(
      8, 99, { roleType: AccountRoleType.ADMIN } as any,
    )).rejects.toBeInstanceOf(ConflictException);
    expect(manager.query).toHaveBeenCalledTimes(2);
  });

  it('links carrier acceptance and decline audit events to the reverse assignment', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{
          id: 8, returnId: 7, status: 'offered', providerId: 44, hubId: 3,
          providerStatus: 'verified',
        }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.respondReverseCarrierAssignment(
      8, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 44 } as any,
      true, 'Accepted',
    );
    expect(manager.query.mock.calls[2][1]).toEqual([
      7, 'reverse_carrier_accepted', 'reverse-response:8', 'buyer', 'transport', 501,
      AccountRoleType.TRANSPORT_PROVIDER, 'Accepted', null, 3, 8, null, 44,
    ]);
  });

  it('records buyer-to-carrier custody only for the assigned active provider after acceptance', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 8, returnId: 7, status: 'accepted', providerId: 44, hubId: null, providerStatus: 'verified' }])
        .mockResolvedValueOnce([{ id: 7, status: 'approved', buyerId: 21 }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.collectReverseReturn(
      8, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 44 } as any, 'https://res.cloudinary.com/kentexa/image/upload/returns/8.jpg',
    );
    expect(String(manager.query.mock.calls[2][0])).toContain("status='collected'");
    expect(String(manager.query.mock.calls[3][0])).toContain("status='in_transit'");
    expect(manager.query.mock.calls[4][1]).toEqual([
      7, 'reverse_carrier_collected', 'reverse-collect:8', 'buyer', 'transport', 501,
      AccountRoleType.TRANSPORT_PROVIDER, 'Carrier physically collected return.',
      'https://res.cloudinary.com/kentexa/image/upload/returns/8.jpg', null, 8, 21, 44,
    ]);
  });

  it('rejects a collection retry that supplies different custody evidence', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{
          id: 8, returnId: 7, status: 'collected', providerId: 44, hubId: null,
          providerStatus: 'verified',
          collectionEvidenceRef: 'https://res.cloudinary.com/kentexa/image/upload/returns/original.jpg',
        }])
        .mockResolvedValueOnce([{ id: 7, status: 'in_transit', buyerId: 21 }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.collectReverseReturn(
      8, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 44 } as any,
      'https://res.cloudinary.com/kentexa/image/upload/returns/different.jpg',
    )).rejects.toBeInstanceOf(ConflictException);
    expect(manager.query).toHaveBeenCalledTimes(2);
  });

  it('rejects a delivery retry that supplies different custody evidence', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{
          id: 8, returnId: 7, status: 'delivered', providerId: 44, hubId: null,
          providerStatus: 'verified',
          deliveryEvidenceRef: 'https://res.cloudinary.com/kentexa/image/upload/returns/original.jpg',
        }])
        .mockResolvedValueOnce([{ id: 7, status: 'in_transit', sellerId: 30 }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.deliverReverseReturn(
      8, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 44 } as any,
      'https://res.cloudinary.com/kentexa/image/upload/returns/different.jpg',
    )).rejects.toBeInstanceOf(ConflictException);
    expect(manager.query).toHaveBeenCalledTimes(2);
  });

  it('requires an active assigned provider and an in-transit return before carrier delivery', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 8, returnId: 7, status: 'collected', providerId: 44, hubId: 3, providerStatus: 'verified' }])
        .mockResolvedValueOnce([{ id: 7, status: 'in_transit', sellerId: 30 }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.deliverReverseReturn(
      8, 501, { roleType: AccountRoleType.TRANSPORT_PROVIDER, profileId: 44 } as any, 'https://res.cloudinary.com/kentexa/image/upload/returns/8-delivered.jpg',
    );
    expect(String(manager.query.mock.calls[2][0])).toContain("status='delivered'");
    expect(manager.query.mock.calls[3][1]).toEqual([
      7, 'reverse_carrier_delivered_to_seller', 'reverse-deliver:8', 'transport', 'seller', 501,
      AccountRoleType.TRANSPORT_PROVIDER, 'Carrier reports delivery; seller confirmation is still required.',
      'https://res.cloudinary.com/kentexa/image/upload/returns/8-delivered.jpg', 3, 8, 44, 30,
    ]);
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


  it('requires a delivered reverse assignment before seller receipt', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 7, status: 'in_transit', sellerId: 30 }])
        .mockResolvedValueOnce([]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.confirmSellerReceipt(
      7, 30, 30, 'https://res.cloudinary.com/kentexa/image/upload/returns/seller-receipt.jpg',
    )).rejects.toBeInstanceOf(ConflictException);
    expect(manager.query).toHaveBeenCalledTimes(2);
  });

  it('does not let a different seller confirm reverse return receipt', async () => {
    const manager = {
      query: jest.fn().mockResolvedValueOnce([{ id: 7, status: 'in_transit', sellerId: 30 }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await expect(service.confirmSellerReceipt(
      7, 31, 31, 'https://res.cloudinary.com/kentexa/image/upload/returns/seller-receipt.jpg',
    )).rejects.toBeInstanceOf(ForbiddenException);
    expect(manager.query).toHaveBeenCalledTimes(1);
  });

  it('allows seller receipt without optional evidence while recording the custody event', async () => {
    const manager = {
      query: jest.fn()
        .mockResolvedValueOnce([{ id: 7, status: 'in_transit', sellerId: 30 }])
        .mockResolvedValueOnce([{ id: 12, providerId: 44, hubId: 5 }])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 7, status: 'received' }]),
    };
    dataSource.transaction.mockImplementationOnce((work: any) => work(manager));
    await service.confirmSellerReceipt(7, 30, 30);
    const eventCall = manager.query.mock.calls.find((call: any[]) =>
      String(call[0]).includes('INSERT INTO public.order_return_custody_event'));
    expect(eventCall).toBeDefined();
    expect(eventCall[1][8]).toBeNull();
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
    const inspectionEvent = manager.query.mock.calls.find((call: any[]) =>
      String(call[0]).includes('INSERT INTO public.order_return_custody_event') &&
      call[1]?.[1] === 'return_inspected');
    expect(inspectionEvent?.[1]).toEqual([
      7, 'return_inspected', 'inspection:7', 'seller', 'seller', 30, 'seller', 'Seal intact', null, null, null, null, null,
    ]);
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

});
