import {
  IsBoolean,
  IsArray,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  IsObject,
  ValidateNested,
  Matches,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  ValidationArguments,
} from 'class-validator';
import { Type } from 'class-transformer';
import { CATEGORIES, CATEGORY_KEYS } from '../../categories/categories.data';

@ValidatorConstraint({ name: 'validProductImages', async: false })
class ValidProductImagesConstraint implements ValidatorConstraintInterface {
  validate(images: unknown, args: ValidationArguments): boolean {
    const product = args.object as CreateProductDto;
    const required = product.availableOnline !== false || product.productType === 'digital';

    if (images === undefined || images === null) return !required;
    if (!Array.isArray(images) || images.length > 20) return false;
    if (required && images.length < 1) return false;
    const mediaMinimum = required && product.category
      ? CATEGORIES[product.category]?.mediaRules?.minImages ?? 1
      : 1;
    if (required && images.length < mediaMinimum) return false;

    return images.every((image) => {
      if (typeof image !== 'string') return false;
      try {
        const parsed = new URL(image);
        return parsed.protocol === 'https:' && Boolean(parsed.hostname);
      } catch {
        return false;
      }
    });
  }

  defaultMessage(args: ValidationArguments): string {
    const product = args.object as CreateProductDto;
    if (product.availableOnline !== false || product.productType === 'digital') {
      const minimum = product.category
        ? CATEGORIES[product.category]?.mediaRules?.minImages ?? 1
        : 1;
      return `At least ${minimum} valid HTTPS photo(s) are required for this Marketplace category`;
    }
    return 'Product photos must be valid HTTPS URLs (maximum 20)';
  }
}

export enum ShippingMethod {
  DIRECT = 'direct',
  AGENT = 'agent',
}

// Layer 1 seller verification — digital products (eBooks/PDFs/etc). Kept
// as a small nested object rather than flattening onto CreateProductDto
// so its fields only ever apply when productType === 'digital'.
export class DigitalAssetDto {
  @IsString()
  cloudinaryPublicId: string;

  @IsString()
  format: string;

  @IsNumber()
  @Min(0)
  fileSizeBytes: number;

  @IsOptional()
  @IsString()
  licenseType?: string;

  @IsBoolean()
  copyrightDeclared: boolean;
}

export class CreateProductDto {
  @IsString()
  @Matches(/\S/)
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsNumber()
  @Min(1)
  basePrice: number;

  // Duka page (owner 2026-11-18): optional old price, shown crossed out when above the price.
  @IsOptional()
  @IsNumber()
  @Min(0)
  compareAtPrice?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  deliveryFee?: number;

  @IsInt()
  @Min(0)
  stock: number;

  @IsOptional()
  @IsIn(CATEGORY_KEYS)
  category?: string;

  @IsOptional()
  @IsString()
  subcategory?: string;

  // Model number/name e.g. "Samsung A15 128GB" — lets wholesale buyers reference
  // an exact product over WhatsApp when a seller lists many similar items.
  @IsOptional()
  @IsString()
  model?: string;

  // Key-value spec pairs e.g. { "Resolution": "1080P", "Battery": "2 hrs" }
  @IsOptional()
  @IsObject()
  specs?: Record<string, string>;

  // Short feature bullets e.g. ["WiFi Live View", "Night Vision", "Motion Detection"]
  @IsOptional()
  @IsArray()
  features?: string[];

  // POS-only physical inventory may omit photos. Any supplied photo is still
  // validated as HTTPS, and Marketplace/digital listings require at least one.
  @Validate(ValidProductImagesConstraint)
  images?: string[];

  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  @IsOptional()
  @IsEnum(ShippingMethod)
  shippingMethod?: ShippingMethod;

  @IsOptional()
  @IsString()
  estimatedDelivery?: string;

  @IsOptional()
  @IsString()
  shippingNotes?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  weightKg?: number;

  // Previously missing from this DTO — the global ValidationPipe's
  // whitelist:true silently stripped both before the service ever saw
  // them, so sellers could never actually set a custom boda fee or city
  // even though bodaFee directly drives delivery-fee math in orders.
  @IsOptional()
  @IsNumber()
  @Min(0)
  bodaFee?: number;

  @IsOptional()
  @IsString()
  sellerCity?: string;

  // Optional structured brand (src/brands/) — never required. Setting
  // this does NOT claim authorization; ProductsService computes the
  // authorized-seller badge separately, live, from
  // BrandAuthorizationsService.
  @IsOptional()
  @IsInt()
  brandId?: number;

  // Optional per-product warranty length override in months (spec §15) —
  // falls back to the brand's own defaultWarrantyMonths when unset.
  @IsOptional()
  @IsInt()
  warrantyMonths?: number;

  // Optional link to the brand's own canonical catalog entry
  // (src/products/entities/official-product.entity.ts) — never required.
  // When set, other sellers' listings on the same official item are
  // surfaced as otherOffers on this product's read.
  @IsOptional()
  @IsInt()
  officialProductId?: number;

  // ── Unified inventory (BIS Local Shop POS) ──────────────────────────────
  @IsOptional()
  @IsString()
  sku?: string;

  @IsOptional()
  @IsString()
  barcode?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costPrice?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  minStockThreshold?: number;

  @IsOptional()
  @IsBoolean()
  availableOnline?: boolean;

  @IsOptional()
  @IsBoolean()
  availableInStore?: boolean;

  // Seller's explicit Cash-on-Delivery permission for this product — never
  // assumed. Defaults to false in the entity when omitted.
  @IsOptional()
  @IsBoolean()
  codEnabled?: boolean;

  // ── Digital products (Layer 1 seller verification) ─────────────────────
  @IsOptional()
  @IsIn(['physical', 'digital'])
  productType?: 'physical' | 'digital';

  @IsOptional()
  @ValidateNested()
  @Type(() => DigitalAssetDto)
  digitalAsset?: DigitalAssetDto;
}
