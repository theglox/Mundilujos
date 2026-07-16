// lib/catalog/catalog-filters.ts
export interface CatalogItem {
  index: number;
  category: string;
  material: string;
  price: number;
}

export interface ActiveFilters {
  category?: string[];
  material?: string[];
  price?: string[];
  saletype?: string[];
}

export function matchesFilters(item: CatalogItem, filters: ActiveFilters): boolean {
  if (filters.category?.length && !filters.category.includes(item.category)) return false;
  if (filters.material?.length && !filters.material.includes(item.material)) return false;
  if (filters.price?.length) {
    const inRange = filters.price.some((range) => isInPriceRange(item.price, range));
    if (!inRange) return false;
  }
  return true;
}

function isInPriceRange(price: number, range: string): boolean {
  if (range === "0-50000") return price < 50000;
  if (range === "50000-150000") return price >= 50000 && price <= 150000;
  if (range === "150000+") return price > 150000;
  return false;
}

export type SortMode = "featured" | "price-asc" | "price-desc" | "newest";

export function sortItems<T extends CatalogItem>(items: T[], mode: SortMode): T[] {
  const copy = [...items];
  if (mode === "price-asc") return copy.sort((a, b) => a.price - b.price);
  if (mode === "price-desc") return copy.sort((a, b) => b.price - a.price);
  return copy.sort((a, b) => a.index - b.index);
}

export function paginate<T>(items: T[], page: number, perPage: number): T[] {
  const start = (page - 1) * perPage;
  return items.slice(start, start + perPage);
}