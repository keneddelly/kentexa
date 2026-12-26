import { AddOrderCostPriceSnapshot1800012000000 } from './1800012000000-AddOrderCostPriceSnapshot';

describe('AddOrderCostPriceSnapshot1800012000000', () => {
  it('adds a nullable cost snapshot without guessing legacy order costs', async () => {
    const query = jest.fn(async () => undefined);
    await new AddOrderCostPriceSnapshot1800012000000().up({ query } as any);
    expect(query).toHaveBeenCalledWith(expect.stringContaining(
      'ADD COLUMN IF NOT EXISTS "costPriceSnapshot" numeric(12,2) NULL',
    ));
    expect(query).not.toHaveBeenCalledWith(expect.stringMatching(/UPDATE\s+public\."order"/i));
  });

  it('drops only the snapshot column on rollback', async () => {
    const query = jest.fn(async () => undefined);
    await new AddOrderCostPriceSnapshot1800012000000().down({ query } as any);
    expect(query).toHaveBeenCalledWith(expect.stringContaining(
      'DROP COLUMN IF EXISTS "costPriceSnapshot"',
    ));
  });
});
