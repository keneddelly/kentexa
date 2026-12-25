import { ConflictException } from '@nestjs/common';
import { OrdersService } from './orders.service';
import { PosStockAllocationMode } from '../inventory/entities/pos-stock-allocation.entity';
import { InventoryMovementReason } from '../inventory/entities/inventory-movement.entity';

describe('OrdersService online location stock routing', () => {
  function subject() {
    const service: any = Object.create(OrdersService.prototype);
    service.productsService = {
      decreaseStockWithMovement: jest.fn().mockResolvedValue({
        movement: { id: 41 }, soldOut: false,
      }),
      decreaseStockAtLocationWithMovement: jest.fn().mockResolvedValue({
        movement: { id: 42 }, soldOut: true,
      }),
    };
    return service;
  }

  it('keeps products without a location configuration on legacy shared stock', async () => {
    const service = subject();
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 5, stock: 9, workspaceId: null }])
      .mockResolvedValueOnce([]) };
    const result = await service.deductOrderStockWithinTransaction(manager, 5, 2, 70, 3);
    expect(result).toEqual({
      movementId: 41, stockMode: PosStockAllocationMode.LEGACY_SHARED,
      stockLocationId: null, soldOut: false,
    });
    expect(service.productsService.decreaseStockWithMovement).toHaveBeenCalledWith(
      5, 2, InventoryMovementReason.KENTEXA_ONLINE,
      { referenceType: 'order', referenceId: 70, userId: 3, manager },
    );
    expect(service.productsService.decreaseStockAtLocationWithMovement).not.toHaveBeenCalled();
  });

  it('keeps prepared products on the legacy path until activation', async () => {
    const service = subject();
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 5, stock: 9, workspaceId: 10 }])
      .mockResolvedValueOnce([{ status: 'prepared', workspaceId: 10, onlineFulfilmentLocationId: 4 }]) };
    const result = await service.deductOrderStockWithinTransaction(manager, 5, 2, 71, 3);
    expect(result.stockMode).toBe(PosStockAllocationMode.LEGACY_SHARED);
    expect(service.productsService.decreaseStockWithMovement).toHaveBeenCalledTimes(1);
  });

  it('uses only the configured online fulfilment location for an active product', async () => {
    const service = subject();
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 5, stock: 9, workspaceId: 10 }])
      .mockResolvedValueOnce([{ status: 'active', workspaceId: 10, onlineFulfilmentLocationId: 4 }]) };
    const result = await service.deductOrderStockWithinTransaction(manager, 5, 2, 72, 3);
    expect(result).toEqual({
      movementId: 42, stockMode: PosStockAllocationMode.LOCATION_MANAGED,
      stockLocationId: 4, soldOut: true,
    });
    expect(service.productsService.decreaseStockAtLocationWithMovement).toHaveBeenCalledWith(
      5, 2, InventoryMovementReason.KENTEXA_ONLINE, 4, 10,
      { referenceType: 'order', referenceId: 72, userId: 3, manager },
    );
    expect(service.productsService.decreaseStockWithMovement).not.toHaveBeenCalled();
  });

  it('uses an explicitly selected location for a seller-created manual order', async () => {
    const service = subject();
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 5, stock: 9, workspaceId: 10 }])
      .mockResolvedValueOnce([{ status: 'active', workspaceId: 10, onlineFulfilmentLocationId: 4 }]) };
    const result = await service.deductOrderStockWithinTransaction(manager, 5, 2, 74, 3, {
      reason: InventoryMovementReason.MANUAL, stockLocationId: 8, requireExplicitLocation: true,
    });
    expect(result).toMatchObject({ stockMode: PosStockAllocationMode.LOCATION_MANAGED, stockLocationId: 8 });
    expect(service.productsService.decreaseStockAtLocationWithMovement).toHaveBeenCalledWith(
      5, 2, InventoryMovementReason.MANUAL, 8, 10,
      { referenceType: 'order', referenceId: 74, userId: 3, manager, locationPurpose: 'selected_location' },
    );
  });

  it('requires an explicit location for seller-created orders on active products', async () => {
    const service = subject();
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 5, stock: 9, workspaceId: 10 }])
      .mockResolvedValueOnce([{ status: 'active', workspaceId: 10, onlineFulfilmentLocationId: 4 }]) };
    await expect(service.deductOrderStockWithinTransaction(manager, 5, 2, 75, 3, {
      reason: InventoryMovementReason.MANUAL, requireExplicitLocation: true,
    })).rejects.toThrow('Choose a stock location');
    expect(service.productsService.decreaseStockAtLocationWithMovement).not.toHaveBeenCalled();
  });

  it('blocks suspended product configuration instead of silently falling back to shared stock', async () => {
    const service = subject();
    const manager = { query: jest.fn()
      .mockResolvedValueOnce([{ id: 5, stock: 9, workspaceId: 10 }])
      .mockResolvedValueOnce([{ status: 'suspended', workspaceId: 10, onlineFulfilmentLocationId: 4 }]) };
    await expect(service.deductOrderStockWithinTransaction(manager, 5, 2, 73, 3))
      .rejects.toBeInstanceOf(ConflictException);
    expect(service.productsService.decreaseStockWithMovement).not.toHaveBeenCalled();
    expect(service.productsService.decreaseStockAtLocationWithMovement).not.toHaveBeenCalled();
  });
});
