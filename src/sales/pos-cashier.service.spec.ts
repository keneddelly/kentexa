import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PosCashierService, hashPin } from './pos-cashier.service';

describe('PosCashierService.list', () => {
  const rows = [{ userId: 9, name: 'Cashier', phone: '0712', owner: false }];
  const pins = [{ userId: 9, salt: 'a1b2c3', pinHash: 'f'.repeat(64) }];
  const makeService = () => {
    const db = { query: jest.fn()
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce(rows)
      .mockResolvedValueOnce(pins) };
    return { service: new PosCashierService(db as any), db };
  };

  it('does not return PIN salts or verifiers to ordinary POS users', async () => {
    const { service } = makeService();
    const result = await service.list(1, false);
    expect(result.cashiers[0]).toMatchObject({ userId: 9, hasPin: true });
    expect(result.cashiers[0]).not.toHaveProperty('salt');
    expect(result.cashiers[0]).not.toHaveProperty('pinHash');
  });

  it('returns PIN verifiers only when the caller can manage the team', async () => {
    const { service } = makeService();
    const result = await service.list(1, true);
    expect(result.cashiers[0]).toMatchObject({ userId: 9, hasPin: true, salt: 'a1b2c3', pinHash: 'f'.repeat(64) });
  });
});

describe('PosCashierService.onDuty', () => {
  const makeService = (cashier = true) => {
    const db = { query: jest.fn(async () => cashier ? [{ ok: 1 }] : []) };
    return { service: new PosCashierService(db as any), db };
  };

  it('uses the caller only when no cashier was supplied', async () => {
    const { service, db } = makeService();
    await expect(service.onDuty(1, 2, undefined)).resolves.toBe(2);
    await expect(service.onDuty(1, 2, '')).resolves.toBe(2);
    expect(db.query).not.toHaveBeenCalled();
  });

  it.each(['abc', '2.5', '0', '-1', '  ', '9007199254740992', 2.5, NaN, Infinity])(
    'rejects malformed explicit cashier identity %p instead of silently attributing caller',
    async (requested) => {
      const { service, db } = makeService();
      await expect(service.onDuty(1, 2, requested)).rejects.toBeInstanceOf(BadRequestException);
      expect(db.query).not.toHaveBeenCalled();
    },
  );

  it('requires a server-verifiable PIN proof before switching to another cashier', async () => {
    const { service } = makeService();
    await expect(service.onDuty(1, 2, 9)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('accepts an active cashier only with the current stored PIN verifier', async () => {
    const proof = hashPin('salt', '1234');
    const db = { query: jest.fn()
      .mockResolvedValueOnce([{ ok: 1 }])
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([{ pinHash: proof }]) };
    const service = new PosCashierService(db as any);
    await expect(service.onDuty(1, 2, '9', proof)).resolves.toBe(9);
    expect(db.query).toHaveBeenCalledTimes(3);
  });

  it('rejects a stale or incorrect PIN proof', async () => {
    const db = { query: jest.fn()
      .mockResolvedValueOnce([{ ok: 1 }])
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([{ pinHash: hashPin('salt', '1234') }]) };
    const service = new PosCashierService(db as any);
    await expect(service.onDuty(1, 2, 9, hashPin('salt', '9999'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a valid id that is not an authorized cashier', async () => {
    const { service } = makeService(false);
    await expect(service.onDuty(1, 2, 9)).rejects.toBeInstanceOf(ForbiddenException);
  });
});


describe('PosCashierService.setPin verifier refresh', () => {
  it('returns the new verifier to a cashier setting their own PIN', async () => {
    const db = { query: jest.fn()
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([{ ok: true }])
      .mockResolvedValueOnce([]) };
    const service = new PosCashierService(db as any);
    const result = await service.setPin(1, 9, false, 9, '1234');
    expect(result).toMatchObject({ userId: 9, hasPin: true, salt: expect.any(String), pinHash: expect.any(String) });
    expect(result.pinHash).toBe(hashPin(result.salt, '1234'));
  });
});
