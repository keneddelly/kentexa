import { createHash } from 'crypto';
import { CreateCheckoutDto } from './dto/create-checkout.dto';

/**
 * Builds a deterministic server-side identity for all inputs that can affect
 * orders created by a marketplace checkout. checkoutKey and transport-only
 * metadata are deliberately excluded.
 *
 * Cart line order is preserved because it defines durable lineIndex values.
 * Lipa proofs are sorted by seller so harmless array reordering does not
 * change the request identity.
 */
export function canonicalCheckoutPayload(dto: CreateCheckoutDto): string {
  const payload = {
    items: (dto.items || []).map((item) => ({
      productId: item.productId,
      quantity: item.quantity,
      resaleOfferId: item.resaleOfferId ?? null,
      resaleSource: item.resaleSource ?? null,
    })),
    deliveryAddress: dto.deliveryAddress ?? null,
    phone: dto.phone ?? null,
    recipientName: dto.recipientName ?? null,
    deliveryMethod: dto.deliveryMethod ?? null,
    paymentMethod: dto.paymentMethod ?? null,
    shippingMethod: dto.shippingMethod ?? null,
    regionId: dto.regionId ?? null,
    districtId: dto.districtId ?? null,
    wardId: dto.wardId ?? null,
    needsCollection: dto.needsCollection ?? null,
    isRuralCollection: dto.isRuralCollection ?? null,
    lipaProofs: (dto.lipaProofs || [])
      .map((proof) => ({
        sellerId: proof.sellerId,
        proofId: proof.proofId,
        reference: proof.reference ?? null,
      }))
      .sort((a, b) =>
        a.sellerId - b.sellerId ||
        a.proofId.localeCompare(b.proofId) ||
        String(a.reference ?? '').localeCompare(String(b.reference ?? '')),
      ),
  };

  return JSON.stringify(payload);
}

/** SHA-256 hex digest for storage in checkout_request.payloadHash. */
export function hashCheckoutPayload(dto: CreateCheckoutDto): string {
  return createHash('sha256').update(canonicalCheckoutPayload(dto), 'utf8').digest('hex');
}
