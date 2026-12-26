import { SalesController } from './sales.controller';

describe('SalesController POS cashier attribution', () => {
  it('passes the validated on-duty cashier into sale creation and stamps the same cashier', async () => {
    const service = { isCashierReplay: jest.fn(async () => false), createSale: jest.fn(async () => ({ id: 77 })) };
    const sellerScope = {
      resolve: jest.fn(async () => 1),
      resolveScope: jest.fn(async () => ({ workspaceId: 42, delegated: false })),
    };
    const cashiers = {
      onDuty: jest.fn(async () => 9),
      stamp: jest.fn(async () => undefined),
    };
    const controller = new SalesController(
      service as any, sellerScope as any, {} as any, {} as any, cashiers as any,
    );
    const request = { user: { id: 2 } };
    const dto = { channel: 'local_pos', cashierUserId: 9, cashierPinProof: 'a'.repeat(64) } as any;
    const context = { activeRole: 'seller' } as any;

    await expect(controller.create(request, dto, context)).resolves.toEqual({ id: 77 });
    expect(service.isCashierReplay).not.toHaveBeenCalled(); // No clientSaleId: this is a new sale, not a replay.
    expect(cashiers.onDuty).toHaveBeenCalledWith(1, 2, 9, 'a'.repeat(64));
    expect(service.createSale).toHaveBeenCalledWith(1, 9, dto, { workspaceId: 42, delegated: false });
    expect(cashiers.stamp).toHaveBeenCalledWith(77, 9);
  });
});


describe('SalesController COD balance cashier attribution', () => {
  it('validates the selected cashier PIN before recording a balance collection', async () => {
    const service = { recordCodBalancePayment: jest.fn(async () => ({ id: 18, balanceDue: 0 })) };
    const sellerScope = {
      resolve: jest.fn(async () => 1),
      resolveScope: jest.fn(async () => ({ workspaceId: 42, delegated: false })),
    };
    const cashiers = { onDuty: jest.fn(async () => 9) };
    const controller = new SalesController(
      service as any, sellerScope as any, {} as any, {} as any, cashiers as any,
    );
    const request = { user: { id: 2 } };
    const body = { paymentMethod: 'mpesa', cashierUserId: 9, cashierPinProof: 'b'.repeat(64) };
    const context = { activeRole: 'seller' } as any;

    await expect(controller.collectCodBalance(request, 18, body, context))
      .resolves.toEqual({ id: 18, balanceDue: 0 });
    expect(cashiers.onDuty).toHaveBeenCalledWith(1, 2, 9, 'b'.repeat(64));
    expect(service.recordCodBalancePayment).toHaveBeenCalledWith(1, 18, 'mpesa', { workspaceId: 42, delegated: false }, 9);
  });
});


describe('SalesController POS lost-response replay', () => {
  it('reuses immutable cashier attribution without stale PIN only for an existing matching sale id', async () => {
    const service = {
      isCashierReplay: jest.fn(async () => true),
      createSale: jest.fn(async () => ({ id: 91 })),
    };
    const sellerScope = {
      resolve: jest.fn(async () => 1),
      resolveScope: jest.fn(async () => ({ workspaceId: 42, delegated: false })),
    };
    const cashiers = {
      onDuty: jest.fn(async () => { throw new Error('PIN should not be rechecked for a committed replay'); }),
      stamp: jest.fn(async () => undefined),
    };
    const controller = new SalesController(service as any, sellerScope as any, {} as any, {} as any, cashiers as any);
    const dto = { channel: 'local_pos', clientSaleId: '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f', cashierUserId: 9, cashierPinProof: 'old-proof' } as any;
    await expect(controller.create({ user: { id: 2 } }, dto, { activeRole: 'seller' } as any)).resolves.toEqual({ id: 91 });
    expect(service.isCashierReplay).toHaveBeenCalledWith(1, dto.clientSaleId, 9, { workspaceId: 42, delegated: false });
    expect(cashiers.onDuty).not.toHaveBeenCalled();
    expect(service.createSale).toHaveBeenCalledWith(1, 9, dto, { workspaceId: 42, delegated: false });
    expect(cashiers.stamp).toHaveBeenCalledWith(91, 9);
  });

  it('still requires normal PIN validation when no matching committed replay exists', async () => {
    const service = { isCashierReplay: jest.fn(async () => false), createSale: jest.fn(async () => ({ id: 92 })) };
    const sellerScope = { resolve: jest.fn(async () => 1), resolveScope: jest.fn(async () => ({ workspaceId: 42, delegated: false })) };
    const cashiers = { onDuty: jest.fn(async () => 9), stamp: jest.fn(async () => undefined) };
    const controller = new SalesController(service as any, sellerScope as any, {} as any, {} as any, cashiers as any);
    const dto = { channel: 'local_pos', clientSaleId: '3f2b8c1e-9a4d-4c6b-8e2f-1a2b3c4d5e6f', cashierUserId: 9, cashierPinProof: 'current-proof' } as any;
    await controller.create({ user: { id: 2 } }, dto, { activeRole: 'seller' } as any);
    expect(cashiers.onDuty).toHaveBeenCalledWith(1, 2, 9, 'current-proof');
  });
});
