import { createHash } from 'crypto';
import { hashPin } from './pos-cashier.service';

// "Badilisha mhudumu" (owner approved 2026-11-03): the till checks a PIN offline with the same hash.
describe('cashier PIN', () => {
  it('is SHA-256 of salt + PIN (what the till computes with SubtleCrypto)', () => {
    expect(hashPin('a1b2', '1234')).toBe(createHash('sha256').update('a1b21234').digest('hex'));
    expect(hashPin('a1b2', '1234')).not.toBe(hashPin('a1b3', '1234'));
  });
});


describe('POS cashier sale attribution', () => {
  it('fills cashierUserId only once so an idempotent replay cannot overwrite the original cashier', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([]);
    const { PosCashierService } = await import('./pos-cashier.service');
    const service = new PosCashierService({ query } as any);

    await service.stamp(42, 7);
    await service.stamp(42, 9);

    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[1][0]).toContain('"cashierUserId" IS NULL');
    expect(query.mock.calls[1][1]).toEqual([42, 7]);
    expect(query.mock.calls[2][1]).toEqual([42, 9]);
  });

  it('rejects invalid sale or cashier identifiers without writing', async () => {
    const query = jest.fn().mockResolvedValue([{ ok: true }]);
    const { PosCashierService } = await import('./pos-cashier.service');
    const service = new PosCashierService({ query } as any);

    await service.stamp(0, 7);
    await service.stamp(42, 0);

    expect(query).not.toHaveBeenCalled();
  });
});
