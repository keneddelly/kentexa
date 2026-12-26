import { AddSaleItemCostPriceSnapshot1800011000000 } from './1800011000000-AddSaleItemCostPriceSnapshot';

describe('AddSaleItemCostPriceSnapshot1800011000000', () => {
  it('adds a nullable decimal snapshot without guessing legacy costs', async () => {
    const query = jest.fn(async () => undefined);
    const migration = new AddSaleItemCostPriceSnapshot1800011000000();
    await migration.up({ query } as any);
    expect(query).toHaveBeenCalledWith(expect.stringContaining(
      'ADD COLUMN IF NOT EXISTS "costPriceSnapshot" numeric(12,2) NULL',
    ));
    expect(query).not.toHaveBeenCalledWith(expect.stringMatching(/UPDATE\s+public\.sale_item/i));
  });

  it('drops only the snapshot column on rollback', async () => {
    const query = jest.fn(async () => undefined);
    await new AddSaleItemCostPriceSnapshot1800011000000().down({ query } as any);
    expect(query).toHaveBeenCalledWith(expect.stringContaining(
      'DROP COLUMN IF EXISTS "costPriceSnapshot"',
    ));
  });
});
