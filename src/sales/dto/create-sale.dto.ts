import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
  ArrayMinSize,
} from 'class-validator';
import { Type } from 'class-transformer';
import { SaleChannel, SalePaymentMethod } from '../entities/sale.entity';

export class SaleItemDto {
  @IsInt()
  productId: number;

  @IsInt()
  @Min(1)
  quantity: number;

  // Overrides the product's own displayPrice — a cashier occasionally sells
  // below list price; omit to just charge the product's normal price.
  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  lineDiscount?: number;
}

export class CreateSaleDto {
  @IsEnum(SaleChannel)
  channel: SaleChannel;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => SaleItemDto)
  items: SaleItemDto[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  discountAmount?: number;

  @IsEnum(SalePaymentMethod)
  paymentMethod: SalePaymentMethod;

  @IsNumber()
  @Min(0)
  amountPaid: number;

  // Cash on Delivery — the only way amountPaid may be less than the sale
  // total (see SalesService.createSale()'s validation). Requires
  // customerPhone so there's someone to collect the balance from later.
  @IsOptional()
  @IsBoolean()
  isCod?: boolean;

  // POS (owner 2026-11-02): a paid sale the cashier marked "Itatumwa kwa mteja".
  @IsOptional()
  @IsBoolean()
  toShip?: boolean;

  @IsOptional()
  @IsInt()
  customerId?: number;

  @IsOptional()
  @IsString()
  customerName?: string;

  @IsOptional()
  @IsString()
  customerPhone?: string;

  // ── POS part 1 (owner 2026-10-27) ──────────────────────────────────────────
  // The till's own id for this sale (a UUID, also for a sale made offline): sending it
  // again records the sale once.
  @IsOptional()
  @IsString()
  clientSaleId?: string;

  // When a sale made offline really happened (ISO time), at most 30 days ago.
  @IsOptional()
  @IsString()
  soldAt?: string;

  // A split payment: [{ method, amount, reference? }]. Checked in SalesService.
  @IsOptional()
  @IsArray()
  payments?: Array<{ method: string; amount: number; reference?: string }>;

  // "Deni": the customer takes the goods and owes the rest (needs name and phone).
  @IsOptional()
  @IsBoolean()
  credit?: boolean;

  // "Badilisha mhudumu" (owner 2026-11-03): the cashier on duty at the till (checked by the server).
  // Gate E: explicit stock location selected by the cashier for this sale.
  @IsOptional()
  @IsInt()
  @Min(1)
  stockLocationId?: number;

  @IsOptional()
  @IsInt()
  cashierUserId?: number;

  @IsOptional()
  @IsString()
  cashierPinProof?: string;
}
