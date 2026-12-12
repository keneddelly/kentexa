import { saleLive } from './salePrice';

const now = Date.parse('2026-12-12T08:00:00Z');

test('a sale is live only below the regular price and before its end', () => {
  expect(saleLive({ basePrice: 10000, salePrice: 8000 }, now)).toBe(true);
  expect(saleLive({ basePrice: 10000, salePrice: 8000, saleEndsAt: '2026-12-20T00:00:00Z' }, now)).toBe(true);
  expect(saleLive({ basePrice: 10000, salePrice: 8000, saleEndsAt: '2026-12-10T00:00:00Z' }, now)).toBe(false);
  expect(saleLive({ basePrice: 10000, salePrice: 10000 }, now)).toBe(false);
  expect(saleLive({ basePrice: 10000, salePrice: null }, now)).toBe(false);
  expect(saleLive(null, now)).toBe(false);
});
