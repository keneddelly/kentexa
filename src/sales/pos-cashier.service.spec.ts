import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PosCashierService } from './pos-cashier.service';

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

  it('accepts a valid active cashier id supplied as a number or numeric string', async () => {
    const { service } = makeService();
    await expect(service.onDuty(1, 2, 9)).resolves.toBe(9);
    await expect(service.onDuty(1, 2, '9')).resolves.toBe(9);
  });

  it('rejects a valid id that is not an authorized cashier', async () => {
    const { service } = makeService(false);
    await expect(service.onDuty(1, 2, 9)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
