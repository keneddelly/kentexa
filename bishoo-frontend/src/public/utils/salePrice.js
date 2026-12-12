/**
 * salePrice.js — whether a product's or service's sale is live right now (owner approved 2026-12-12).
 * Mirrors src/pricing/sale-price.ts on the server: a sale counts only when its price is above zero,
 * below the regular price, and not past its end date. The server decides what is charged.
 */
export const saleLive = (item, now = Date.now()) => {
  if (!item) return false;
  const sale = Number(item.salePrice);
  const regular = Number(item.basePrice ?? item.price);
  if (!(sale > 0) || !(sale < regular)) return false;
  if (!item.saleEndsAt) return true;
  return new Date(item.saleEndsAt).getTime() > now;
};

/**
 * The per-unit price the buyer pays for one line (owner approved 2026-12-12).
 * Matches the server: the live sale price, else the item's basePrice (what priceOrder charges).
 * The seller's delivery fee is never part of it: delivery is priced by the shipment engine at checkout.
 */
export const unitPrice = (item, now = Date.now()) => {
  if (!item) return 0;
  if (saleLive(item, now)) return Number(item.salePrice);
  return Number(item.basePrice || item.price || 0);
};
