import { SalesController } from './sales.controller';

describe('SalesController POS cashier attribution', () => {
  it('passes the validated on-duty cashier into sale creation and stamps the same cashier', async () => {
    const service = { createSale: jest.fn(async () => ({ id: 77 })) };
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
    expect(cashiers.onDuty).toHaveBeenCalledWith(1, 2, 9, 'a'.repeat(64));
    expect(service.createSale).toHaveBeenCalledWith(1, 9, dto, { workspaceId: 42, delegated: false });
    expect(cashiers.stamp).toHaveBeenCalledWith(77, 9);
  });
});
