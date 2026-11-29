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
  const POST = { title: 'camera cctv', body: '', category: 'Usalama' };

  beforeAll(async () => {
    client = new Client(config!);
    await client.connect();
    await resetB5BTestSchema(client);
    await client.query(`CREATE TABLE public.commerce_profile (id int PRIMARY KEY, "ownerId" int NOT NULL, type text NOT NULL,
      username text, "displayName" text, "photoUrl" text, status text NOT NULL, "hiddenFromPublic" boolean NOT NULL DEFAULT false)`);
    await client.query(`CREATE TABLE public.classified (id int PRIMARY KEY, title text, price numeric, category text,
      subcategory text, location text, images text[], "commerceProfileId" int, "sellerId" int, status text NOT NULL,
      "createdAt" timestamptz NOT NULL)`);
    await client.query(`CREATE TABLE public.product (id int PRIMARY KEY, name text NOT NULL, "displayPrice" numeric, category text,
      subcategory text, images text[], "commerceProfileId" int, "isActive" boolean NOT NULL, "availableOnline" boolean NOT NULL,
      stock int NOT NULL, "createdAt" timestamptz NOT NULL)`);
    await client.query(`CREATE TABLE public.service_ad (id int PRIMARY KEY, title text, price numeric, category text,
      subcategory text, images text[], "commerceProfileId" int, "providerId" int, status text NOT NULL, "createdAt" timestamptz NOT NULL)`);
    await client.query(`CREATE TABLE public.identity_profile (id serial PRIMARY KEY, "userId" int NOT NULL, status text NOT NULL)`);

    // Profiles: 1 = owner 50's active public business; 2 = owner 60's business hidden from public; 3 = pending business.
    await client.query(`INSERT INTO public.commerce_profile (id, "ownerId", type, username, "displayName", status, "hiddenFromPublic") VALUES
      (1, 50, 'business', 'duka1', 'Duka Moja', 'active', false),
      (2, 60, 'business', 'duka2', 'Duka Mbili', 'active', true),
      (3, 50, 'business', 'duka3', 'Duka Tatu', 'pending', false)`);
    await client.query(`INSERT INTO public.identity_profile ("userId", status) VALUES (50, 'verified'), (51, 'pending')`);

    // Classifieds. 3 is an older listing with no profile id: it belongs to seller 50, so it resolves to business 1.
    // 4 belongs to seller 61, who has no business. 5 is on a hidden profile. 6 is sold. 7 does not match.
    await client.query(`INSERT INTO public.classified VALUES
      (1, 'CCTV camera 4 za ofisi', 85000, 'Usalama', 'Kamera', 'Dar', '{}', 1, 50, 'active', '2026-11-01'),
      (2, 'Camera CCTV za nyumba', 60000, 'Usalama', 'Kamera', 'Dar', '{}', 1, 50, 'active', '2026-11-02'),
      (3, 'CCTV camera ya zamani', 45000, 'Usalama', 'Kamera', 'Dar', '{}', NULL, 50, 'active', '2026-08-01'),
      (4, 'CCTV camera bila biashara', 30000, 'Usalama', 'Kamera', 'Dar', '{}', NULL, 61, 'active', '2026-08-02'),
      (5, 'CCTV camera ya duka lililofichwa', 30000, 'Usalama', 'Kamera', 'Dar', '{}', 2, 60, 'active', '2026-11-03'),
      (6, 'CCTV camera imeuzwa', 30000, 'Usalama', 'Kamera', 'Dar', '{}', 1, 50, 'sold', '2026-11-04'),
      (7, 'Simu tracking', 1000, 'Vifaa', 'Simu', 'Dar', '{}', 1, 50, 'active', '2026-11-05')`);

    await client.query(`INSERT INTO public.product VALUES
      (1, 'CCTV camera', 120000, 'Usalama', 'Kamera', '{}', 1, true, true, 5, '2026-11-01'),
      (2, 'CCTV camera', 120000, 'Usalama', 'Kamera', '{}', 1, true, true, 0, '2026-11-01'),
      (3, 'CCTV camera', 120000, 'Usalama', 'Kamera', '{}', 1, false, true, 5, '2026-11-01')`);
    await client.query(`INSERT INTO public.service_ad VALUES
      (1, 'Ufungaji wa CCTV camera', 20000, 'Usalama', 'Kamera', '{}', 1, 50, 'active', '2026-11-01'),
      (2, 'Ufungaji wa CCTV camera', 20000, 'Usalama', 'Kamera', '{}', 1, 51, 'active', '2026-11-01'),
      (3, 'Ufungaji wa CCTV camera', 20000, 'Usalama', 'Kamera', '{}', 1, 51, 'active', '2026-09-01')`);
  });
  afterAll(async () => { if (client) await client.end(); });

  it('ads: active ads of public businesses, including older ads with no profile id, matched strictly', async () => {
    const rows = (await client.query(RELATED_AD_SQL())).rows;
    expect(pickRelatedAds(POST.title, POST.body, POST.category, rows).map((r) => r.id)).toEqual([2, 1, 3]);
  });

  it('products: only active, online, in-stock products of a public business', async () => {
    const rows = (await client.query(RELATED_PRODUCT_SQL())).rows;
    expect(pickRelatedAds(POST.title, POST.body, POST.category, rows).map((r) => r.id)).toEqual([1]);
  });

  it('services: verified-poster ads after the rule start, and older ads regardless', async () => {
    const rows = (await client.query(RELATED_SERVICE_SQL())).rows;
    expect(pickRelatedAds(POST.title, POST.body, POST.category, rows).map((r) => r.id)).toEqual([1, 3]);
  });
});
