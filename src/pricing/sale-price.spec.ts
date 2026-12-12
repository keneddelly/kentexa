import { effectivePrice, validateSale, withSale } from './sale-price';

const now = new Date('2026-12-12T08:00:00Z');
const later = new Date('2026-12-20T08:00:00Z');
const earlier = new Date('2026-12-10T08:00:00Z');

describe('effectivePrice', () => {
  it('uses the regular price when there is no sale', () => {
    expect(effectivePrice(10000, null, now)).toEqual({ price: 10000, regularPrice: 10000, onSale: false });
  });
  it('uses the sale price while it runs', () => {
    expect(effectivePrice(10000, { salePrice: 8000, saleEndsAt: later }, now)).toEqual({ price: 8000, regularPrice: 10000, onSale: true });
  });
  it('goes back to the regular price after the end date', () => {
    expect(effectivePrice(10000, { salePrice: 8000, saleEndsAt: earlier }, now).price).toBe(10000);
  });
  it('an open-ended sale (no end date) stays on', () => {
    expect(effectivePrice(10000, { salePrice: 8000, saleEndsAt: null }, now).onSale).toBe(true);
  });
  it('ignores a sale that is not below the regular price', () => {
    expect(effectivePrice(10000, { salePrice: 10000 }, now).onSale).toBe(false);
    expect(effectivePrice(10000, { salePrice: 12000 }, now).onSale).toBe(false);
  });
  it('accepts numeric strings from the database', () => {
    expect(effectivePrice('10000.00', { salePrice: '8000.00' }, now).price).toBe(8000);
  });
});

describe('validateSale', () => {
  it('accepts a sale up to 50% off with a future end', () => {
    expect(validateSale(10000, { salePrice: 8000, saleEndsAt: later }, now)).toBeNull();
    expect(validateSale(10000, { salePrice: 5000 }, now)).toBeNull();
  });
  it('rejects a sale deeper than 50%', () => {
    expect(validateSale(10000, { salePrice: 4999 }, now)).not.toBeNull();
  });
  it('rejects a price that is not lower, zero or missing', () => {
    expect(validateSale(10000, { salePrice: 10000 }, now)).not.toBeNull();
    expect(validateSale(10000, { salePrice: 0 }, now)).not.toBeNull();
    expect(validateSale(10000, {}, now)).not.toBeNull();
  });
  it('rejects an end date in the past or an invalid one', () => {
    expect(validateSale(10000, { salePrice: 8000, saleEndsAt: earlier }, now)).not.toBeNull();
    expect(validateSale(10000, { salePrice: 8000, saleEndsAt: 'nope' }, now)).not.toBeNull();
  });
});

describe('withSale', () => {
  it('replaces basePrice only while a sale is live', () => {
    const live = { basePrice: 10000, salePrice: 8000, saleEndsAt: later };
    expect(withSale(live, now)?.basePrice).toBe(8000);
    expect(withSale({ ...live, saleEndsAt: earlier }, now)?.basePrice).toBe(10000);
    expect(withSale(null)).toBeNull();
  });
});
