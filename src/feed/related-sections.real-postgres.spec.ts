import { Client } from 'pg';
import { getB5BTestConnectionConfig, resetB5BTestSchema } from '../business/b5b-closure-test-db';
import { pickRelatedAds } from './related-ads';
import { RELATED_AD_SQL, RELATED_PRODUCT_SQL, RELATED_SERVICE_SQL } from './related-candidates';

/**
 * "Under a post" sections against real PostgreSQL: the exact candidate SQL the feed runs,
 * then the strict match. Tables mirror the real entity columns used by those queries.
 */
const config = getB5BTestConnectionConfig();
const suite = config ? describe : describe.skip;

suite('related sections (ads, products, services): real PostgreSQL', () => {
  jest.setTimeout(60000);
  let client: Client;
  const POST = { title: 'tracking software for business', body: '', category: 'Teknolojia' };

  beforeAll(async () => {
    client = new Client(config!);
    await client.connect();
    await resetB5BTestSchema(client);
    await client.query(`CREATE TABLE public.commerce_profile (id int PRIMARY KEY, username text, "displayName" text,
      "photoUrl" text, status text NOT NULL, "hiddenFromPublic" boolean NOT NULL DEFAULT false)`);
    await client.query(`CREATE TABLE public.classified (id int PRIMARY KEY, title text, price numeric, category text,
      subcategory text, location text, images text[], "commerceProfileId" int, status text NOT NULL, "createdAt" timestamptz NOT NULL)`);
    await client.query(`CREATE TABLE public.product (id int PRIMARY KEY, name text NOT NULL, "displayPrice" numeric, category text,
      subcategory text, images text[], "commerceProfileId" int, "isActive" boolean NOT NULL, "availableOnline" boolean NOT NULL,
      stock int NOT NULL, "createdAt" timestamptz NOT NULL)`);
    await client.query(`CREATE TABLE public.service_ad (id int PRIMARY KEY, title text, price numeric, category text,
      subcategory text, images text[], "commerceProfileId" int, "providerId" int, status text NOT NULL, "createdAt" timestamptz NOT NULL)`);
    await client.query(`CREATE TABLE public.identity_profile (id serial PRIMARY KEY, "userId" int NOT NULL, status text NOT NULL)`);

    // Profiles: 1 active and public; 2 hidden from public; 3 pending.
    await client.query(`INSERT INTO public.commerce_profile (id, username, "displayName", status, "hiddenFromPublic") VALUES
      (1, 'duka1', 'Duka Moja', 'active', false), (2, 'duka2', 'Duka Mbili', 'active', true), (3, 'duka3', 'Duka Tatu', 'pending', false)`);
    await client.query(`INSERT INTO public.identity_profile ("userId", status) VALUES (50, 'verified'), (51, 'pending')`);

    await client.query(`INSERT INTO public.classified VALUES
      (1, 'GPS tracking software kwa lori', 85000, 'Teknolojia', 'Software', 'Dar', '{}', 1, 'active', '2026-11-01'),
      (2, 'tracking software', 1000, 'Teknolojia', 'Software', 'Dar', '{}', 2, 'active', '2026-11-01'),
      (3, 'Simu tracking', 1000, 'Vifaa', 'Simu', 'Dar', '{}', 1, 'active', '2026-11-01'),
      (4, 'tracking software', 1000, 'Teknolojia', 'Software', 'Dar', '{}', 1, 'sold', '2026-11-01')`);
    await client.query(`INSERT INTO public.product VALUES
      (1, 'Kifaa cha tracking software', 120000, 'Teknolojia', 'Software', '{}', 1, true, true, 5, '2026-11-01'),
      (2, 'Kifaa cha tracking software', 120000, 'Teknolojia', 'Software', '{}', 1, true, true, 0, '2026-11-01'),
      (3, 'Kifaa cha tracking software', 120000, 'Teknolojia', 'Software', '{}', 1, false, true, 5, '2026-11-01')`);
    await client.query(`INSERT INTO public.service_ad VALUES
      (1, 'Ufungaji wa tracking software', 20000, 'Teknolojia', 'Software', '{}', 1, 50, 'active', '2026-11-01'),
      (2, 'Ufungaji wa tracking software', 20000, 'Teknolojia', 'Software', '{}', 1, 51, 'active', '2026-11-01'),
      (3, 'Ufungaji wa tracking software', 20000, 'Teknolojia', 'Software', '{}', 1, 51, 'active', '2026-09-01')`);
  });
  afterAll(async () => { if (client) await client.end(); });

  it('ads: only the active ad of a public profile that matches strictly', async () => {
    const rows = (await client.query(RELATED_AD_SQL())).rows;
    expect(pickRelatedAds(POST.title, POST.body, POST.category, rows).map((r) => r.id)).toEqual([1]);
  });

  it('products: only active, online, in-stock products of a public profile', async () => {
    const rows = (await client.query(RELATED_PRODUCT_SQL())).rows;
    expect(pickRelatedAds(POST.title, POST.body, POST.category, rows).map((r) => r.id)).toEqual([1]);
  });

  it('services: verified-poster ads after the rule start, and older ads regardless', async () => {
    const rows = (await client.query(RELATED_SERVICE_SQL())).rows;
    expect(pickRelatedAds(POST.title, POST.body, POST.category, rows).map((r) => r.id)).toEqual([1, 3]);
  });
});
