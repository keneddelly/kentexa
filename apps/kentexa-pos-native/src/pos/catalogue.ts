import { nativeApi } from "../auth/nativeApi";
import { loadCatalog, saveCatalog } from "../storage/posDatabase";

export type PosProduct = {
  id: number;
  name: string;
  sku: string | null;
  barcode: string | null;
  category: string | null;
  price: number;
  stock: number;
  image: string | null;
  costPrice: number | null;
};

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

export function mapTillProducts(rows: unknown): PosProduct[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter((item) => item && typeof item === "object" &&
    (item as Record<string, unknown>).isActive !== false &&
    (item as Record<string, unknown>).availableInStore !== false).map((raw) => {
    const p = raw as Record<string, unknown>;
    const images = Array.isArray(p.images) ? p.images : [];
    const id = Number(p.id);
    return {
      id,
      name: typeof p.name === "string" ? p.name : "",
      sku: typeof p.sku === "string" && p.sku ? p.sku : null,
      barcode: typeof p.barcode === "string" && p.barcode ? p.barcode : null,
      category: typeof p.category === "string" ? p.category :
        typeof p.subcategory === "string" ? p.subcategory : null,
      price: money(p.displayPrice),
      stock: money(p.stock),
      image: typeof images[0] === "string" ? images[0] :
        typeof p.image === "string" ? p.image : null,
      costPrice: p.costPrice === null || p.costPrice === undefined ? null : money(p.costPrice),
    };
  }).filter((p) => Number.isSafeInteger(p.id) && p.id > 0 && p.name.length > 0);
}

/** Mirrors the existing web POS endpoint and profile selection contract. */
export async function refreshTillCatalogue(
  scopeKey: string,
  commerceProfileId?: number | null,
): Promise<PosProduct[]> {
  const query = commerceProfileId ? `?commerceProfileId=${encodeURIComponent(String(commerceProfileId))}` : "";
  const response = await nativeApi.get<unknown>(`/products/my/products${query}`);
  const products = mapTillProducts(response);
  await saveCatalog(scopeKey, products);
  return products;
}

export async function readTillCatalogue(scopeKey: string): Promise<PosProduct[]> {
  return loadCatalog<PosProduct>(scopeKey);
}
