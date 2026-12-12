/**
 * Sales on products and services (owner approved 2026-12-12: customer price only, max 50% off,
 * optional end date). Pure functions: no database, no clock except the `now` argument.
 */
export const MAX_SALE_DISCOUNT = 0.5;

export interface SaleFields {
  salePrice?: number | string | null;
  saleEndsAt?: Date | string | null;
}

export interface EffectivePrice {
  price: number;        // what the customer pays now
  regularPrice: number; // the normal price (crossed out while on sale)
  onSale: boolean;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** The price a customer pays right now, given the regular price and any sale. */
export function effectivePrice(regular: unknown, sale: SaleFields | null | undefined, now: Date = new Date()): EffectivePrice {
  const reg = num(regular);
  const salePrice = num(sale?.salePrice);
  const endsAt = sale?.saleEndsAt ? new Date(sale.saleEndsAt) : null;
  const live = salePrice > 0 && salePrice < reg && (!endsAt || endsAt.getTime() > now.getTime());
  return live ? { price: salePrice, regularPrice: reg, onSale: true } : { price: reg, regularPrice: reg, onSale: false };
}

/** Validates a sale the seller is setting. Returns an error message, or null when valid. */
export function validateSale(regular: unknown, sale: SaleFields, now: Date = new Date()): string | null {
  const reg = num(regular);
  const salePrice = num(sale.salePrice);
  if (!(salePrice > 0)) return 'Bei ya punguzo lazima iwe kubwa kuliko sifuri.';
  if (!(salePrice < reg)) return 'Bei ya punguzo lazima iwe chini ya bei ya kawaida.';
  if (salePrice < reg * (1 - MAX_SALE_DISCOUNT)) return 'Punguzo lisizidi asilimia 50.';
  if (sale.saleEndsAt) {
    const endsAt = new Date(sale.saleEndsAt);
    if (Number.isNaN(endsAt.getTime())) return 'Tarehe ya mwisho si sahihi.';
    if (endsAt.getTime() <= now.getTime()) return 'Tarehe ya mwisho lazima iwe baadaye.';
  }
  return null;
}

/** A product's price while its sale runs (owner approved 2026-12-12): the sale price replaces the
 * regular basePrice for the order, exactly as a resale price does. Expired or invalid sales are ignored. */
export function withSale<T>(product: T, now: Date = new Date()): T {
  if (!product) return product;
  const p = product as unknown as SaleFields & { basePrice?: unknown };
  const e = effectivePrice(p.basePrice, p, now);
  return e.onSale ? ({ ...(product as object), basePrice: e.price } as unknown as T) : product;
}
