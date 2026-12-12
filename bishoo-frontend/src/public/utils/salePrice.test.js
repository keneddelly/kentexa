import { saleLive, unitPrice } from './salePrice';

const now = Date.parse('2026-12-12T08:00:00Z');

test('a sale is live only below the regular price and before its end', () => {
  expect(saleLive({ basePrice: 10000, salePrice: 8000 }, now)).toBe(true);
  expect(saleLive({ basePrice: 10000, salePrice: 8000, saleEndsAt: '2026-12-20T00:00:00Z' }, now)).toBe(true);
  expect(saleLive({ basePrice: 10000, salePrice: 8000, saleEndsAt: '2026-12-10T00:00:00Z' }, now)).toBe(false);
  expect(saleLive({ basePrice: 10000, salePrice: 10000 }, now)).toBe(false);
  expect(saleLive({ basePrice: 10000, salePrice: null }, now)).toBe(false);
  expect(saleLive(null, now)).toBe(false);
});

describe('unitPrice', () => {
  const now = Date.UTC(2026, 11, 12);
  it('charges the base price when there is no sale, never the delivery fee', () => {
    expect(unitPrice({ basePrice: 5000, deliveryFee: 2000 }, now)).toBe(5000);
  });
  it('uses the live sale price', () => {
    expect(unitPrice({ basePrice: 5000, salePrice: 4000 }, now)).toBe(4000);
  });
  it('falls back to base once the sale has ended', () => {
    expect(unitPrice({ basePrice: 5000, salePrice: 4000, saleEndsAt: new Date(now - 1).toISOString() }, now)).toBe(5000);
  });
});
