import type { PublicProductSort } from "@/lib/public-product-listing";

export type ListingSearchParams = Record<string, string | string[] | undefined>;

const supportedSorts: PublicProductSort[] = ["featured", "newest", "oldest", "price_asc", "price_desc", "name_asc", "name_desc"];
const pricePattern = /^\d{1,8}(?:\.\d{1,2})?$/;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function many(value: string | string[] | undefined) {
  const values = Array.isArray(value) ? value : value ? [value] : [];
  return [...new Set(values.map((item) => item.trim()).filter((item) => item.length > 0 && item.length <= 80))].slice(0, 20);
}

export function parseStorefrontListingState(params: ListingSearchParams) {
  const query = (first(params.query) ?? first(params.search) ?? first(params.q) ?? "").trim().slice(0, 100);
  const minCandidate = first(params.minPrice) ?? "";
  const maxCandidate = first(params.maxPrice) ?? "";
  const minPrice = pricePattern.test(minCandidate) ? minCandidate : undefined;
  const maxPrice = pricePattern.test(maxCandidate) ? maxCandidate : undefined;
  const safePriceRange = minPrice && maxPrice && Number(minPrice) > Number(maxPrice) ? {} : { minPrice, maxPrice };
  const pageValue = Number.parseInt(first(params.page) ?? "1", 10);
  const genderValue = (first(params.gender) ?? "").toUpperCase();
  const gender = ["MEN", "WOMEN", "UNISEX", "KIDS"].includes(genderValue)
    ? genderValue as "MEN" | "WOMEN" | "UNISEX" | "KIDS"
    : undefined;
  const sortValue = first(params.sort) as PublicProductSort | undefined;
  return {
    query: query || undefined,
    page: Number.isFinite(pageValue) ? Math.max(1, Math.min(100_000, pageValue)) : 1,
    sort: sortValue && supportedSorts.includes(sortValue) ? sortValue : "newest" as const,
    gender,
    currency: /^[A-Za-z]{3}$/.test(first(params.currency) ?? "") ? first(params.currency)!.toUpperCase() : undefined,
    colors: many(params.color),
    sizes: many(params.size),
    minPrice: safePriceRange.minPrice,
    maxPrice: safePriceRange.maxPrice,
    inStock: first(params.inStock) === "1",
    newArrivals: first(params.newArrivals) === "1",
    category: (first(params.category) ?? "").trim().slice(0, 240) || undefined,
  };
}
