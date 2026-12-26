import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PosCashierService, hashPin } from './pos-cashier.service';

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
