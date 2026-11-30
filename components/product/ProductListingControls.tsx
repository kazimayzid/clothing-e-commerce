"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SlidersHorizontal, X } from "lucide-react";
import PriceRangeSlider from "@/components/product/PriceRangeSlider";

type CategoryOption = { id: string; label: string; value: string; depth: number };
type Props = {
  basePath: string;
  categories: CategoryOption[];
  colors: string[];
  sizes: string[];
  currencies: string[];
  priceRange: { min: string; max: string } | null;
  currency?: string;
  mobile?: boolean;
};

function queryHref(path: string, values: URLSearchParams) {
  const query = values.toString();
  return query ? `${path}?${query}` : path;
}

export default function ProductListingControls({ basePath, categories, colors, sizes, currencies, priceRange, currency, mobile = false }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const searchString = searchParams.toString();
  const pendingParams = useRef<URLSearchParams | null>(null);
  const pendingPath = useRef<string | null>(null);
  const timer = useRef<number | null>(null);
  const [urlState, setUrlState] = useState<{ url: string; optimistic: string | null }>({ url: searchString, optimistic: null });
  const [open, setOpen] = useState(false);
  if (urlState.url !== searchString) {
    setUrlState({ url: searchString, optimistic: null });
  }
  const currentSearchString = urlState.optimistic ?? searchString;
  const currentParams = new URLSearchParams(currentSearchString);
  const requestedCurrency = currentParams.get("currency") ?? (currencies.length === 1 ? currencies[0] : undefined);
  const rangeCurrency = requestedCurrency === currency ? currency : undefined;

  const scheduleNavigation = useCallback((params: URLSearchParams, path = pathname || basePath) => {
    setUrlState((current) => ({ ...current, optimistic: params.toString() }));
    pendingParams.current = params;
    pendingPath.current = path;
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const nextParams = pendingParams.current;
      const nextPath = pendingPath.current;
      pendingParams.current = null;
      pendingPath.current = null;
      timer.current = null;
      if (nextParams && nextPath) router.push(queryHref(nextPath, nextParams), { scroll: false });
    }, 90);
  }, [basePath, pathname, router]);

  const updateFilter = useCallback((key: string, value: string, checked?: boolean) => {
    const params = new URLSearchParams((pendingParams.current ?? new URLSearchParams(currentSearchString)).toString());
    if (checked === undefined) {
      if (value) params.set(key, value);
      else params.delete(key);
    } else {
      const values = params.getAll(key).filter((item) => item !== value);
      params.delete(key);
      const nextValues = checked ? [...values, value] : values;
      nextValues.forEach((item) => params.append(key, item));
    }
    params.delete("page");
    scheduleNavigation(params);
  }, [currentSearchString, scheduleNavigation]);

  const selectedColors = currentParams.getAll("color");
  const selectedSizes = currentParams.getAll("size");
  const activeCount = ["category", "gender", "color", "size", "currency", "minPrice", "maxPrice", "inStock", "newArrivals"]
    .reduce((count, key) => count + currentParams.getAll(key).filter(Boolean).length, 0);

  const commitPrice = useCallback((minimum: number, maximum: number) => {
    if (!priceRange) return;
    const minBound = Number(priceRange.min);
    const maxBound = Number(priceRange.max);
    const params = new URLSearchParams((pendingParams.current ?? new URLSearchParams(currentSearchString)).toString());
    const low = Math.max(minBound, Math.min(maxBound, minimum));
    const high = Math.max(low, Math.min(maxBound, maximum));
    if (low <= minBound) params.delete("minPrice"); else params.set("minPrice", low.toFixed(2));
    if (high >= maxBound) params.delete("maxPrice"); else params.set("maxPrice", high.toFixed(2));
    params.delete("page");
    scheduleNavigation(params);
  }, [currentSearchString, priceRange, scheduleNavigation]);

  useEffect(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    pendingParams.current = null;
    pendingPath.current = null;
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    };
  }, [searchString]);

  const controls = <div className="space-y-6">
    {categories.length > 0 && <label className="block text-xs font-medium text-stone-700">Category<select value={currentParams.get("category") ?? ""} onChange={(event) => {
      const value = event.target.value;
      const params = new URLSearchParams((pendingParams.current ?? new URLSearchParams(currentSearchString)).toString());
      params.delete("page");
      if (value) params.set("category", value);
      else params.delete("category");
      scheduleNavigation(params, "/shop");
    }} className="mt-2 h-10 w-full rounded border border-stone-200 bg-white px-3 text-sm"><option value="">All categories</option>{categories.map((category) => <option key={category.id} value={category.value}>{"　".repeat(category.depth)}{category.label}</option>)}</select></label>}
    <label className="block text-xs font-medium text-stone-700">Department<select value={currentParams.get("gender") ?? ""} onChange={(event) => updateFilter("gender", event.target.value)} className="mt-2 h-10 w-full rounded border border-stone-200 bg-white px-3 text-sm"><option value="">All departments</option><option value="MEN">Men</option><option value="WOMEN">Women</option><option value="KIDS">Kids</option><option value="UNISEX">Unisex</option></select></label>
    {colors.length > 0 && <fieldset><legend className="text-xs font-medium text-stone-700">Color</legend><div className="mt-2 grid grid-cols-2 gap-2">{colors.map((color) => <label key={color} className="flex items-center gap-2 text-xs text-stone-600"><input type="checkbox" checked={selectedColors.includes(color)} onChange={(event) => updateFilter("color", color, event.target.checked)} className="accent-stone-900" />{color}</label>)}</div></fieldset>}
    {sizes.length > 0 && <fieldset><legend className="text-xs font-medium text-stone-700">Size</legend><div className="mt-2 flex flex-wrap gap-2">{sizes.map((size) => <label key={size} className="flex items-center gap-1.5 rounded border border-stone-200 px-2 py-1.5 text-xs text-stone-600"><input type="checkbox" checked={selectedSizes.includes(size)} onChange={(event) => updateFilter("size", size, event.target.checked)} className="accent-stone-900" />{size}</label>)}</div></fieldset>}
    {currencies.length > 1 && <label className="block text-xs font-medium text-stone-700">Price currency<select value={currentParams.get("currency") ?? ""} onChange={(event) => {
      const params = new URLSearchParams((pendingParams.current ?? new URLSearchParams(currentSearchString)).toString());
      if (event.target.value) params.set("currency", event.target.value); else params.delete("currency");
      params.delete("minPrice"); params.delete("maxPrice"); params.delete("page");
      scheduleNavigation(params);
    }} className="mt-2 h-10 w-full rounded border border-stone-200 bg-white px-3 text-sm"><option value="">Choose currency</option>{currencies.map((availableCurrency) => <option key={availableCurrency} value={availableCurrency}>{availableCurrency}</option>)}</select></label>}
    {priceRange && rangeCurrency ? <PriceRangeSlider key={`${rangeCurrency}-${priceRange.min}-${priceRange.max}`} currency={rangeCurrency} minimum={Number(priceRange.min)} maximum={Number(priceRange.max)} selectedMinimum={currentParams.get("minPrice") ?? undefined} selectedMaximum={currentParams.get("maxPrice") ?? undefined} onCommit={commitPrice} /> : <section className="space-y-2"><h3 className="text-xs font-medium text-stone-700">Price range</h3><p className="text-[11px] text-stone-500">{currencies.length > 1 ? "Choose a currency to view its price range." : "No product prices are available for this category."}</p></section>}
    <label className="flex items-center gap-2 text-xs text-stone-700"><input type="checkbox" checked={currentParams.get("inStock") === "1"} onChange={(event) => updateFilter("inStock", event.target.checked ? "1" : "")} className="accent-stone-900" />In stock</label>
    <label className="flex items-center gap-2 text-xs text-stone-700"><input type="checkbox" checked={currentParams.get("newArrivals") === "1"} onChange={(event) => updateFilter("newArrivals", event.target.checked ? "1" : "")} className="accent-stone-900" />New arrivals</label>
  </div>;

  if (mobile) return <>
    <button type="button" onClick={() => setOpen(true)} className="inline-flex h-10 items-center gap-2 rounded border border-stone-200 px-3 text-xs font-medium text-stone-800 lg:hidden" aria-haspopup="dialog"><SlidersHorizontal className="h-4 w-4" />Filters{activeCount > 0 && <span className="rounded-full bg-stone-900 px-1.5 py-0.5 text-[10px] text-white">{activeCount}</span>}</button>
    {open && <div className="fixed inset-0 z-50 bg-black/40"><section role="dialog" aria-modal="true" aria-label="Product filters" className="absolute inset-y-0 right-0 w-[min(90vw,380px)] overflow-y-auto bg-white p-5 shadow-xl"><div className="mb-5 flex items-center justify-between"><h2 className="font-serif text-xl">Filters</h2><button type="button" autoFocus onClick={() => setOpen(false)} aria-label="Close filters"><X className="h-5 w-5" /></button></div>{controls}</section></div>}
  </>;

  return <aside aria-label="Product filters" className="hidden lg:block"><h2 className="mb-5 font-serif text-xl">Filters</h2>{controls}</aside>;
}

export function ProductListingSearchSort({ query = "" }: { query?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [searchState, setSearchState] = useState({ urlValue: query, value: query });
  if (searchState.urlValue !== query) setSearchState({ urlValue: query, value: query });
  const search = searchState.value;
  useEffect(() => {
    const current = params.get("query") ?? params.get("search") ?? params.get("q") ?? "";
    if (search.trim() === current) return;
    const timerId = window.setTimeout(() => {
      const next = new URLSearchParams(params.toString());
      const value = search.trim();
      if (value) next.set("query", value); else next.delete("query");
      next.delete("q"); next.delete("search"); next.delete("page");
      router.push(queryHref(pathname, next), { scroll: false });
    }, 350);
    return () => window.clearTimeout(timerId);
  }, [search, params, pathname, router]);
  return <div className="flex flex-1 flex-col gap-3 sm:flex-row"><label className="sr-only" htmlFor="product-listing-search">Search products</label><div className="relative min-w-0 flex-1"><input id="product-listing-search" value={search} onChange={(event) => setSearchState((current) => ({ ...current, value: event.target.value }))} placeholder="Search products" className="h-11 w-full rounded border border-stone-200 px-4 pr-10 text-sm" />{search && <button type="button" aria-label="Clear product search" onClick={() => setSearchState((current) => ({ ...current, value: "" }))} className="absolute inset-y-0 right-3 text-lg text-stone-500">×</button>}</div></div>;
}

export function ProductListingSort() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const requestedSort = params.get("sort") ?? "newest";
  const sort = ["featured", "newest", "oldest", "price_asc", "price_desc", "name_asc", "name_desc"].includes(requestedSort) ? requestedSort : "newest";
  return <><label className="sr-only" htmlFor="product-listing-sort">Sort products</label><select id="product-listing-sort" value={sort} onChange={(event) => {
    const next = new URLSearchParams(params.toString());
    next.set("sort", event.target.value); next.delete("page");
    router.push(queryHref(pathname, next), { scroll: false });
  }} className="h-11 rounded border border-stone-200 bg-white px-3 text-xs"><option value="featured">Featured</option><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="price_asc">Price: low to high</option><option value="price_desc">Price: high to low</option><option value="name_asc">Name: A–Z</option><option value="name_desc">Name: Z–A</option></select></>;
}
