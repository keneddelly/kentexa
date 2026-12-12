import { Controller, Get, Logger, Module, Query } from '@nestjs/common';
import { DataSource } from 'typeorm';

/**
 * "Ofa" tray on Home (owner approved 2026-12-12): live sales on products, services and
 * classified flash sales. Public and read-only: only what any visitor may see.
 * Each kind is read on its own, so one missing table never empties the whole tray.
 */
const LIMIT = 20;
const logger = new Logger('SaleOffers');

@Controller('sales')
export class SaleOffersController {
  constructor(private readonly db: DataSource) {}

  private async safe(sql: string, params: unknown[] = []): Promise<any[]> {
    return this.db.query(sql, params).catch((err) => {
      logger.warn(`sale offers query skipped: ${err?.message ?? err}`);
      return [];
    });
  }

  @Get('offers')
  async offers(@Query('limit') limit?: string) {
    const n = Math.min(LIMIT, Math.max(1, Number(limit) || 10));
    const [products, services, classifieds] = await Promise.all([
      this.safe(
        `SELECT p.id, p.name AS title, p."basePrice" AS "regularPrice", p."salePrice" AS "salePrice", p."saleEndsAt" AS "endsAt",
                p.images, COALESCE(cp."displayName", u.name) AS owner
         FROM public.product p
         LEFT JOIN public.commerce_profile cp ON cp.id = p."commerceProfileId"
         LEFT JOIN public."user" u ON u.id = p."sellerId"
         WHERE p."salePrice" > 0 AND p."salePrice" < p."basePrice" AND p."isAvailable" = true AND p.stock > 0
           AND (p."saleEndsAt" IS NULL OR p."saleEndsAt" > now())
         ORDER BY p."saleEndsAt" ASC NULLS LAST, p.id DESC LIMIT $1`, [n]),
      this.safe(
        `SELECT sa.id, sa.title, sa.price AS "regularPrice", s."salePrice" AS "salePrice", s."saleEndsAt" AS "endsAt",
                sa.images, COALESCE(cp."displayName", u.name) AS owner
         FROM public.service_sale s
         JOIN public.service_ad sa ON sa.id = s."serviceAdId"
         LEFT JOIN public.commerce_profile cp ON cp.id = sa."commerceProfileId"
         LEFT JOIN public."user" u ON u.id = sa."providerId"
         WHERE sa.status = 'active' AND s."salePrice" > 0 AND s."salePrice" < sa.price
           AND (s."saleEndsAt" IS NULL OR s."saleEndsAt" > now())
         ORDER BY s."saleEndsAt" ASC NULLS LAST, sa.id DESC LIMIT $1`, [n]),
      this.safe(
        `SELECT c.id, c.title, c.price AS "regularPrice", c."flashSalePrice" AS "salePrice", c."flashSaleEndsAt" AS "endsAt",
                c.images, COALESCE(cp."displayName", u.name) AS owner
         FROM public.classified c
         LEFT JOIN public.commerce_profile cp ON cp.id = c."commerceProfileId"
         LEFT JOIN public."user" u ON u.id = c."sellerId"
         WHERE c."isFlashSale" = true AND c.status = 'active' AND c."flashSalePrice" > 0 AND c."flashSalePrice" < c.price
           AND (c."flashSaleEndsAt" IS NULL OR c."flashSaleEndsAt" > now())
         ORDER BY c."flashSaleEndsAt" ASC NULLS LAST, c.id DESC LIMIT $1`, [n]),
    ]);
    const shape = (kind: string, rows: any[]) => rows.map((r) => ({
      kind,
      id: Number(r.id),
      title: r.title,
      image: Array.isArray(r.images) ? r.images[0] ?? null : null,
      regularPrice: Number(r.regularPrice) || 0,
      salePrice: Number(r.salePrice) || 0,
      endsAt: r.endsAt ?? null,
      owner: r.owner ?? null,
    }));
    const items = [...shape('product', products), ...shape('service', services), ...shape('classified', classifieds)];
    return { items: items.slice(0, n * 2) };
  }
}

@Module({ controllers: [SaleOffersController] })
export class SaleOffersModule {}
