import { InventoryService } from './inventory.service';
import { InventoryMovementReason } from './entities/inventory-movement.entity';

describe('InventoryService location stock offline floor', () => {
  function harness(locationQuantity: number, productStock = locationQuantity) {
    const calls: Array<{ sql: string; params: any[] }> = [];
    const manager = {
      query: jest.fn(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('FROM public.product WHERE id=$1::int FOR UPDATE')) {
          return [{ id: 10, name: 'Item', stock: productStock, sellerId: 1, workspaceId: 9, isAvailable: true }];
        }
        if (sql.includes('FROM public.pos_stock_location l')) return [{ id: 12 }];
        if (sql.includes('FROM public.pos_product_stock_configuration')) {
          return [{ status: 'active', workspaceId: 9, onlineFulfilmentLocationId: 4 }];
        }
        if (sql.includes('AS "locationTotal"')) return [{ locationTotal: productStock, invalidLocationCount: 0 }];
        if (sql.includes('FROM public.pos_stock_balance')) return [{ id: 30, quantity: locationQuantity }];
        if (sql.includes('INSERT INTO public.inventory_movement')) return [{ id: 301 }];
        return [];
      }),
    };
    const service = new InventoryService({} as any);
    return { service, manager, calls };
  }

  it('deducts only available location stock and records the offline oversell remainder', async () => {
    const h = harness(1);
    const result = await h.service.adjustStockAtLocationWithMovement(
      10, -3, InventoryMovementReason.LOCAL_POS, 12, 9,
      { referenceType: 'sale', referenceId: 77, manager: h.manager as any, allowAnyActiveLocation: true, floorAtZero: true },
    );
    expect(result.product.stock).toBe(0);
    expect(result.movement.delta).toBe(-1);
    expect(result.movement.locationBalanceAfter).toBe(0);
    expect(result.movement.note).toMatch(/Imeuzwa nje ya mtandao: 2/);
    const movementInsert = h.calls.find((x) => x.sql.includes('INSERT INTO public.inventory_movement'))!;
    expect(movementInsert.params[1]).toBe(-1);
    expect(movementInsert.params[8]).toMatch(/zaidi ya idadi iliyokuwa imeandikwa/);
  });

  it('records a zero-deduction audit movement when the selected location was already empty', async () => {
    const h = harness(0);
    const result = await h.service.adjustStockAtLocationWithMovement(
      10, -3, InventoryMovementReason.LOCAL_POS, 12, 9,
      { referenceType: 'sale', referenceId: 78, manager: h.manager as any, allowAnyActiveLocation: true, floorAtZero: true },
    );
    expect(result.product.stock).toBe(0);
    expect(result.movement.delta).toBe(0);
    expect(result.movement.note).toMatch(/Imeuzwa nje ya mtandao: 3/);
  });

  it('still rejects an online deduction that exceeds location stock', async () => {
    const h = harness(1);
    await expect(h.service.adjustStockAtLocationWithMovement(
      10, -3, InventoryMovementReason.LOCAL_POS, 12, 9,
      { referenceType: 'sale', referenceId: 79, manager: h.manager as any, allowAnyActiveLocation: true },
    )).rejects.toThrow(/Insufficient stock at the selected POS stock location/);
    expect(h.calls.some((x) => x.sql.includes('UPDATE public.product SET stock'))).toBe(false);
  });
});
