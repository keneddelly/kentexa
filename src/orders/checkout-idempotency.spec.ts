import { canonicalCheckoutPayload, hashCheckoutPayload } from './checkout-idempotency';

const base: any = {
  checkoutKey: 'retry-1',
  items: [
    { productId: 10, quantity: 2, resaleOfferId: 5, resaleSource: 'share' },
    { productId: 11, quantity: 1 },
  ],
  deliveryAddress: 'Kariakoo',
  phone: '+255700000001',
  recipientName: 'Buyer',
  deliveryMethod: 'agent',
  paymentMethod: 'online',
  shippingMethod: 'office',
  regionId: 1,
  districtId: 2,
  wardId: 3,
  needsCollection: false,
  isRuralCollection: false,
  lipaProofs: [
    { sellerId: 22, proofId: 'proof-b', reference: 'ref-b' },
    { sellerId: 11, proofId: 'proof-a', reference: 'ref-a' },
  ],
};

describe('checkout idempotency canonical payload', () => {
  it('produces a deterministic SHA-256 digest', () => {
    expect(hashCheckoutPayload(base)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashCheckoutPayload(base)).toBe(hashCheckoutPayload({ ...base }));
  });

  it('does not bind the digest to checkoutKey', () => {
    expect(hashCheckoutPayload(base)).toBe(hashCheckoutPayload({ ...base, checkoutKey: 'different-key' }));
  });

  it('normalizes Lipa proof ordering without changing proof identity', () => {
    const reordered = { ...base, lipaProofs: [...base.lipaProofs].reverse() };
    expect(canonicalCheckoutPayload(base)).toBe(canonicalCheckoutPayload(reordered));
  });

  it('changes the digest when an order-affecting line input changes', () => {
    const changed = {
      ...base,
      items: [{ ...base.items[0], quantity: 3 }, base.items[1]],
    };
    expect(hashCheckoutPayload(base)).not.toBe(hashCheckoutPayload(changed));
  });

  it('changes the digest when shared delivery/payment inputs change', () => {
    expect(hashCheckoutPayload(base)).not.toBe(hashCheckoutPayload({ ...base, wardId: 99 }));
    expect(hashCheckoutPayload(base)).not.toBe(hashCheckoutPayload({ ...base, paymentMethod: 'cod' }));
    expect(hashCheckoutPayload(base)).not.toBe(hashCheckoutPayload({
      ...base,
      lipaProofs: [{ sellerId: 22, proofId: 'proof-b', reference: 'changed-ref' }, base.lipaProofs[1]],
    }));
  });

  it('preserves cart line order because it defines durable line indexes', () => {
    expect(hashCheckoutPayload(base)).not.toBe(hashCheckoutPayload({
      ...base,
      items: [...base.items].reverse(),
    }));
  });
});
