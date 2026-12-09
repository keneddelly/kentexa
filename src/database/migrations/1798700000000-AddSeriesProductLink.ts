import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Series linked to a digital product (owner-approved design, 2026-12): a creator links one of their
 * digital products to a series; the first episodes stay free, the rest are locked to buyers of the product.
 *   content_series.productId          the linked product (nullable: no link = fully open series)
 *   content_series_episode."isFree"   whether the episode stays open when the series is linked
 * Additive only. Owner rule: never run down() on live.
 */
export class AddSeriesProductLink1798700000000 implements MigrationInterface {
  name = 'AddSeriesProductLink1798700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE public.content_series ADD COLUMN IF NOT EXISTS "productId" integer NULL
      REFERENCES public.product(id) ON DELETE SET NULL`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_content_series_product" ON public.content_series ("productId")`);
    await q.query(`ALTER TABLE public.content_series_episode ADD COLUMN IF NOT EXISTS "isFree" boolean NOT NULL DEFAULT false`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE public.content_series_episode DROP COLUMN IF EXISTS "isFree"`);
    await q.query(`DROP INDEX IF EXISTS public."IDX_content_series_product"`);
    await q.query(`ALTER TABLE public.content_series DROP COLUMN IF EXISTS "productId"`);
  }
}
