import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddListingStats1798600000000 implements MigrationInterface {
  name = 'AddListingStats1798600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS public.listing_daily_stat (
      id SERIAL PRIMARY KEY,
      "listingType" varchar(16) NOT NULL,
      "listingId" integer NOT NULL,
      day date NOT NULL,
      views integer NOT NULL DEFAULT 0,
      "uniqueViews" integer NOT NULL DEFAULT 0,
      CONSTRAINT "UQ_listing_daily_stat" UNIQUE ("listingType", "listingId", day))`);
    await q.query(`CREATE TABLE IF NOT EXISTS public.listing_view_seen (
      id SERIAL PRIMARY KEY,
      "listingType" varchar(16) NOT NULL,
      "listingId" integer NOT NULL,
      day date NOT NULL,
      "subjectKey" varchar(80) NOT NULL,
      CONSTRAINT "UQ_listing_view_seen" UNIQUE ("listingType", "listingId", day, "subjectKey"))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS public.listing_view_seen`);
    await q.query(`DROP TABLE IF EXISTS public.listing_daily_stat`);
  }
}
