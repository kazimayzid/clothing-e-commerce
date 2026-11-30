import Link from "next/link";
import Container from "@/components/layout/Container";
import Breadcrumbs from "@/components/shared/Breadcrumbs";
import ProductCard from "@/components/product/ProductCard";
import ProductListingControls, { ProductListingSearchSort, ProductListingSort } from "@/components/product/ProductListingControls";
import { getActiveCategoryIds, getDescendantCategoryIds, matchCategorySlugPath, resolveProductCategoryIds, type CategoryPathItem, type CategoryRecord } from "@/lib/category-tree";
import { getAllCategoryRecords, getPublicCategoryNavigation, type PublicCategoryNavNode } from "@/lib/product-category-service";
import { getPublicProductFilterOptions, getPublicProductListing } from "@/lib/public-product-listing";
import { parseStorefrontListingState, type ListingSearchParams } from "@/lib/storefront-listing-state";

type CategoryOption = { id: string; label: string; value: string; depth: number };

function flattenNavigation(nodes: PublicCategoryNavNode[], depth = 0): CategoryOption[] {
  return nodes.flatMap((node) => [
    { id: node.id, label: node.label, value: node.href.slice("/categories/".length), depth },
    ...flattenNavigation(node.children, depth + 1),
  ]);
}

function categoryTrail(category: CategoryRecord, categories: CategoryRecord[]): CategoryPathItem[] {
  const byId = new Map(categories.map((entry) => [entry.id, entry]));
  const trail: CategoryPathItem[] = [];
  let current: CategoryRecord | undefined = category;
  const seen = new Set<string>();
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    trail.unshift({ id: current.id, name: current.name, slug: current.slug });
    current = current.parentId ? byId.get(current.parentId) : undefined;
  }
  return trail;
}

function activeFilterChips(state: ReturnType<typeof parseStorefrontListingState>, categoryRequired: boolean, currentCategoryLabel?: string) {
  const chips: { key: string; value: string; label: string }[] = [];
  if (state.query) chips.push({ key: "query", value: state.query, label: `Search: ${state.query}` });
  if (state.gender) chips.push({ key: "gender", value: state.gender, label: state.gender[0] + state.gender.slice(1).toLowerCase() });
  if (state.currency && (state.minPrice || state.maxPrice)) chips.push({ key: "currency", value: state.currency, label: state.currency });
  state.colors.forEach((value) => chips.push({ key: "color", value, label: value }));
  state.sizes.forEach((value) => chips.push({ key: "size", value, label: `Size ${value}` }));
  if (state.currency && state.minPrice) chips.push({ key: "minPrice", value: state.minPrice, label: `${state.currency} from ${state.minPrice}` });
  if (state.currency && state.maxPrice) chips.push({ key: "maxPrice", value: state.maxPrice, label: `${state.currency} up to ${state.maxPrice}` });
  if (state.inStock) chips.push({ key: "inStock", value: "1", label: "In stock" });
  if (state.newArrivals) chips.push({ key: "newArrivals", value: "1", label: "New arrivals" });
  if (state.category && !categoryRequired) chips.push({ key: "category", value: state.category, label: currentCategoryLabel ?? "Category" });
  return chips;
}

function chipHref(basePath: string, state: ListingSearchParams, key: string, value: string) {
  const params = new URLSearchParams();
  for (const [param, raw] of Object.entries(state)) {
    if (key === "currency" && (param === "minPrice" || param === "maxPrice")) continue;
    if (param === key) {
      const values = Array.isArray(raw) ? raw : raw ? [raw] : [];
      values.filter((item) => item !== value).forEach((item) => params.append(param, item));
    } else if (Array.isArray(raw)) raw.forEach((item) => params.append(param, item));
    else if (raw) params.set(param, raw);
  }
  params.delete("page");
  const query = params.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export default async function StorefrontProductListing({
  searchParams,
  category,
  categoryTrailItems,
  categoryRoute = false,
}: {
  searchParams: Promise<ListingSearchParams>;
  category?: CategoryRecord;
  categoryTrailItems?: CategoryPathItem[];
  categoryRoute?: boolean;
}) {
  const [rawParams, allCategories, navigation] = await Promise.all([searchParams, getAllCategoryRecords(), getPublicCategoryNavigation()]);
  const state = parseStorefrontListingState(rawParams);
  const selectedCategory = !category && state.category
    ? matchCategorySlugPath(state.category.split("/").filter(Boolean), allCategories)
      ?? (() => { const record = allCategories.find(({ id, slug, archivedAt }) => !archivedAt && (id === state.category || slug === state.category)); return record ? { category: record, path: categoryTrail(record, allCategories) } : null; })()
    : null;
  const categoryIds = category
    ? getDescendantCategoryIds(category.id, allCategories).filter((id) => getActiveCategoryIds(allCategories).has(id))
    : state.category ? resolveProductCategoryIds(state.category, allCategories, getActiveCategoryIds(allCategories)) : undefined;
  const filterOptions = await getPublicProductFilterOptions(categoryIds, state.currency);
  const colorLookup = new Map(filterOptions.colors.map((value) => [value.toLocaleLowerCase(), value]));
  const sizeLookup = new Map(filterOptions.sizes.map((value) => [value.toLocaleLowerCase(), value]));
  state.colors = [...new Set(state.colors.map((value) => colorLookup.get(value.toLocaleLowerCase())).filter((value): value is string => Boolean(value)))];
  state.sizes = [...new Set(state.sizes.map((value) => sizeLookup.get(value.toLocaleLowerCase())).filter((value): value is string => Boolean(value)))];
  const currency = filterOptions.currency;
  state.currency = currency;
  const result = await getPublicProductListing({
      ...(category ? { categoryId: category.id, includeDescendants: true } : categoryIds ? { categoryIds } : {}),
      search: state.query,
      gender: state.gender,
      currency,
      colors: state.colors,
      sizes: state.sizes,
      inStock: state.inStock,
      newArrivals: state.newArrivals,
      minPrice: currency ? state.minPrice : undefined,
      maxPrice: currency ? state.maxPrice : undefined,
      page: state.page,
      pageSize: 24,
      sort: state.sort,
    });
  const activeCategory = category ?? selectedCategory?.category;
  const title = activeCategory?.name ?? (state.category ? navigation.flatMap((node) => flattenNavigation([node])).find(({ value }) => value === state.category)?.label : undefined) ?? "Shop";
  const categoryOptions = categoryRoute ? [] : flattenNavigation(navigation);
  const basePath = categoryRoute && categoryTrailItems?.length
    ? `/categories/${categoryTrailItems.map(({ slug }) => encodeURIComponent(slug)).join("/")}`
    : "/shop";
  const breadcrumbs = category ? categoryTrailItems ?? categoryTrail(category, allCategories) : selectedCategory?.path ?? [];
  const chips = activeFilterChips(state, categoryRoute, title);
  if (filterOptions.currencies.length > 1 && state.currency && !chips.some(({ key }) => key === "currency")) {
    chips.push({ key: "currency", value: state.currency, label: state.currency });
  }
  const listingPath = state.category && !categoryRoute ? `/categories/${state.category.split("/").map(encodeURIComponent).join("/")}` : basePath;
  const paginationHref = (page: number) => {
    const params = new URLSearchParams();
    if (state.query) params.set("query", state.query);
    if (state.gender) params.set("gender", state.gender);
    state.colors.forEach((value) => params.append("color", value));
    state.sizes.forEach((value) => params.append("size", value));
    if (state.currency && (filterOptions.currencies.length > 1 || state.minPrice || state.maxPrice)) params.set("currency", state.currency);
    if (state.currency && state.minPrice) params.set("minPrice", state.minPrice);
    if (state.currency && state.maxPrice) params.set("maxPrice", state.maxPrice);
    if (state.inStock) params.set("inStock", "1");
    if (state.newArrivals) params.set("newArrivals", "1");
    if (state.category && !categoryRoute) params.set("category", state.category);
    if (state.sort !== "featured") params.set("sort", state.sort);
    params.set("page", String(page));
    return `${listingPath}?${params.toString()}`;
  };

  return <Container><div className="py-8">
    <Breadcrumbs items={breadcrumbs} currentLabel={activeCategory ? undefined : "Shop"} />
    <div className="mb-6"><h1 className="font-serif text-3xl text-stone-900">{activeCategory ? activeCategory.name : "Shop all"}</h1>{activeCategory?.description && <p className="mt-2 max-w-2xl text-sm leading-6 text-stone-600">{activeCategory.description}</p>}{activeCategory && <nav aria-label="Subcategories" className="mt-4 flex flex-wrap gap-2">{allCategories.filter(({ parentId, archivedAt }) => parentId === activeCategory.id && !archivedAt).map((child) => { const childTrail = [...breadcrumbs, { id: child.id, name: child.name, slug: child.slug }]; return <Link key={child.id} href={`/categories/${childTrail.map(({ slug }) => encodeURIComponent(slug)).join("/")}`} className="rounded-full border border-stone-200 px-3 py-1.5 text-xs text-stone-700 hover:border-stone-500">{child.name}</Link>; })}</nav>}<p className="mt-3 text-xs text-stone-500">{result.pagination.total} {result.pagination.total === 1 ? "product" : "products"}</p></div>
    <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center"><ProductListingSearchSort query={state.query} /><ProductListingControls mobile basePath={basePath} categories={categoryOptions} colors={filterOptions.colors} sizes={filterOptions.sizes} currencies={filterOptions.currencies} priceRange={filterOptions.priceRange} currency={currency} /></div>
    {chips.length > 0 && <div className="mb-5 flex flex-wrap items-center gap-2">{chips.map((chip, index) => <Link key={`${chip.key}-${chip.value}-${index}`} href={chipHref(chip.key === "category" ? basePath : listingPath, rawParams, chip.key, chip.value)} className="inline-flex items-center gap-1 rounded-full border border-stone-200 px-3 py-1.5 text-[11px] text-stone-700 hover:border-stone-500">{chip.label}<span aria-hidden="true">×</span></Link>)}<Link href={basePath} className="px-2 py-1 text-[11px] font-medium underline underline-offset-4">Clear all</Link></div>}
    <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]"><ProductListingControls basePath={basePath} categories={categoryOptions} colors={filterOptions.colors} sizes={filterOptions.sizes} currencies={filterOptions.currencies} priceRange={filterOptions.priceRange} currency={currency} /><div><div className="mb-4 flex items-center justify-between"><p className="text-xs text-stone-500">Showing {result.products.length ? (state.page - 1) * 24 + 1 : 0}–{Math.min(state.page * 24, result.pagination.total)} of {result.pagination.total}</p><ProductListingSort /></div>{result.products.length ? <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{result.products.map((product) => <ProductCard key={product.id} product={product} />)}</div> : <div className="py-20 text-center"><h2 className="font-serif text-xl text-stone-800">No products found</h2><p className="mt-2 text-sm text-stone-500">Try adjusting your search or filters.</p><Link href={basePath} className="mt-5 inline-block text-xs underline underline-offset-4">Clear filters</Link></div>}
      {result.pagination.totalPages > 1 && <nav aria-label="Product pages" className="mt-8 flex items-center justify-center gap-4 text-xs"><Link aria-disabled={state.page <= 1} className={`rounded border px-3 py-2 ${state.page <= 1 ? "pointer-events-none opacity-40" : "hover:border-stone-500"}`} href={paginationHref(Math.max(1, state.page - 1))}>Previous</Link><span>Page {state.page} of {result.pagination.totalPages}</span><Link aria-disabled={state.page >= result.pagination.totalPages} className={`rounded border px-3 py-2 ${state.page >= result.pagination.totalPages ? "pointer-events-none opacity-40" : "hover:border-stone-500"}`} href={paginationHref(Math.min(result.pagination.totalPages, state.page + 1))}>Next</Link></nav>}
    </div></div>
  </div></Container>;
}
