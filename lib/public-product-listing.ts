import "server-only";

import { Prisma } from "@/generated/prisma/client";
import type { ProductCardDTO } from "@/types/product";
import { getActiveCategoryIds, getDescendantCategoryIds } from "@/lib/category-tree";
import { getAllCategoryRecords } from "@/lib/product-category-service";
import { prisma } from "@/lib/prisma";

const productCardSelect = {
  id: true,
  title: true,
  slug: true,
  price: true,
  multibuyPrice: true,
  currency: true,
  gender: true,
  isNew: true,
  bestsellerRank: true,
  category: { select: { name: true } },
  images: {
    where: { deletedAt: null, variantId: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: { secureUrl: true, isPrimary: true },
  },
  variants: {
    where: { isActive: true },
    orderBy: [{ name: "asc" }],
    select: {
      id: true,
      name: true,
      size: true,
      colorName: true,
      colorHex: true,
      stockQuantity: true,
      isActive: true,
      images: {
        where: { deletedAt: null },
        orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
        take: 1,
        select: { secureUrl: true, isPrimary: true },
      },
    },
  },
} satisfies Prisma.ProductSelect;

type ProductCardRecord = Prisma.ProductGetPayload<{ select: typeof productCardSelect }>;

function toPublicProductCard(product: ProductCardRecord): ProductCardDTO {
  const firstVariantWithImage = product.variants.find(({ images }) => images.length > 0);
  const commonImage = product.images.find(({ isPrimary }) => isPrimary)?.secureUrl ?? product.images[0]?.secureUrl;
  const primary = product.images.find(({ isPrimary }) => isPrimary)?.secureUrl
    ?? product.images[0]?.secureUrl
    ?? firstVariantWithImage?.images.find(({ isPrimary }) => isPrimary)?.secureUrl
    ?? firstVariantWithImage?.images[0]?.secureUrl
    ?? "";
  const colors = new Set(product.variants.map(({ colorName }) => colorName?.trim().toLocaleLowerCase()).filter(Boolean));
  return {
    id: product.id,
    title: product.title,
    slug: product.slug,
    price: product.price.toFixed(2),
    multibuyPrice: product.multibuyPrice
      ? new Intl.NumberFormat("en-GB", { style: "currency", currency: product.currency.trim() }).format(Number(product.multibuyPrice.toFixed(2)))
      : undefined,
    currency: product.currency.trim(),
    gender: product.gender.toLowerCase() as ProductCardDTO["gender"],
    imageSrc: primary,
    commonImageSrc: commonImage,
    fallbackImageColorName: commonImage ? undefined : firstVariantWithImage?.colorName ?? undefined,
    colorName: product.variants[0]?.colorName ?? "",
    colorCount: colors.size,
    isNew: product.isNew,
    bestsellerRank: product.bestsellerRank ?? undefined,
    sellingFastCount: undefined,
    categoryName: product.category.name,
    variants: product.variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      size: variant.size,
      colorName: variant.colorName,
      colorHex: variant.colorHex,
      isAvailable: variant.isActive && variant.stockQuantity > 0,
      imageSrc: variant.images[0]?.secureUrl,
      primaryImageSrc: variant.images[0]?.isPrimary ? variant.images[0].secureUrl : undefined,
    })),
  };
}

export type PublicProductSort = "featured" | "newest" | "oldest" | "price_asc" | "price_desc" | "name_asc" | "name_desc";

export type PublicProductListingInput = {
  categoryId?: string;
  categoryIds?: string[];
  includeDescendants?: boolean;
  gender?: "MEN" | "WOMEN" | "UNISEX" | "KIDS";
  currency?: string;
  colors?: string[];
  sizes?: string[];
  inStock?: boolean;
  newArrivals?: boolean;
  search?: string;
  minPrice?: string;
  maxPrice?: string;
  page?: number;
  pageSize?: number;
  sort?: PublicProductSort;
};

export async function getPublicProductListing(input: PublicProductListingInput) {
  const categories = await getAllCategoryRecords();
  const visibleCategoryIds = getActiveCategoryIds(categories);
  const categoryIds = input.categoryIds
    ? input.categoryIds.filter((id) => visibleCategoryIds.has(id))
    : input.categoryId
    ? (input.includeDescendants === false ? [input.categoryId] : getDescendantCategoryIds(input.categoryId, categories))
      .filter((id) => visibleCategoryIds.has(id))
    : [...visibleCategoryIds];
  const clauses: Prisma.ProductWhereInput[] = [];
  if (input.gender) clauses.push({ OR: [{ gender: input.gender }, { gender: "UNISEX" }] });
  if (input.newArrivals) clauses.push({ isNew: true });
  if (input.colors?.length || input.sizes?.length || input.inStock) {
    clauses.push({ variants: { some: {
      isActive: true,
      ...(input.colors?.length ? { colorName: { in: input.colors, mode: "insensitive" } } : {}),
      ...(input.sizes?.length ? { size: { in: input.sizes, mode: "insensitive" } } : {}),
      ...(input.inStock ? { stockQuantity: { gt: 0 } } : {}),
    } } });
  }
  if (input.search) clauses.push({ OR: [
    { title: { contains: input.search, mode: "insensitive" } },
    { slug: { contains: input.search, mode: "insensitive" } },
    { tags: { has: input.search.toLowerCase() } },
    { variants: { some: { isActive: true, sku: { contains: input.search, mode: "insensitive" } } } },
  ] });
  const price = input.minPrice || input.maxPrice ? {
    ...(input.minPrice ? { gte: new Prisma.Decimal(input.minPrice) } : {}),
    ...(input.maxPrice ? { lte: new Prisma.Decimal(input.maxPrice) } : {}),
  } : undefined;
  const where: Prisma.ProductWhereInput = {
    status: "PUBLISHED",
    categoryId: { in: categoryIds },
    ...(input.currency ? { currency: input.currency.toUpperCase() } : {}),
    ...(price ? { price } : {}),
    ...(clauses.length ? { AND: clauses } : {}),
  };
  const page = input.page ?? 1;
  const pageSize = input.pageSize ?? 24;
  const sort = input.sort ?? "newest";
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = sort === "featured"
    ? [{ bestsellerRank: { sort: "asc", nulls: "last" } }, { isNew: "desc" }, { createdAt: "desc" }, { id: "asc" }]
    : sort === "price_asc"
    ? [{ price: "asc" }, { id: "asc" }]
    : sort === "price_desc"
      ? [{ price: "desc" }, { id: "asc" }]
      : sort === "name_asc"
        ? [{ title: "asc" }, { id: "asc" }]
        : sort === "name_desc"
          ? [{ title: "desc" }, { id: "asc" }]
      : [{ createdAt: sort === "oldest" ? "asc" : "desc" }, { id: "asc" }];
  const [total, products] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({ where, select: productCardSelect, orderBy, skip: (page - 1) * pageSize, take: pageSize }),
  ]);
  return {
    products: products.map(toPublicProductCard),
    pagination: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

export async function getPublicProductFilterOptions(categoryIds?: string[], requestedCurrency?: string) {
  const categories = await getAllCategoryRecords();
  const visible = getActiveCategoryIds(categories);
  const ids = categoryIds ? categoryIds.filter((id) => visible.has(id)) : [...visible];
  const variantWhere: Prisma.ProductVariantWhereInput = { isActive: true, product: { status: "PUBLISHED", categoryId: { in: ids } } };
  const productWhere: Prisma.ProductWhereInput = { status: "PUBLISHED", categoryId: { in: ids } };
  const [colorGroups, sizeGroups, currencyGroups] = await Promise.all([prisma.productVariant.groupBy({
    by: ["colorName"], where: variantWhere, orderBy: { colorName: "asc" },
  }), prisma.productVariant.groupBy({
    by: ["size"], where: variantWhere, orderBy: { size: "asc" },
  }), prisma.product.groupBy({
    by: ["currency"], where: productWhere, orderBy: { currency: "asc" },
  })]);
  const currencies = currencyGroups.map(({ currency }) => currency.trim().toUpperCase());
  const currency = currencies.find((value) => value === requestedCurrency?.toUpperCase()) ?? (currencies.length === 1 ? currencies[0] : undefined);
  const priceRange = currency ? await prisma.product.aggregate({
    where: { ...productWhere, currency },
    _min: { price: true },
    _max: { price: true },
  }) : null;
  return {
    colors: colorGroups.map(({ colorName }) => colorName?.trim()).filter((value): value is string => Boolean(value)),
    sizes: sizeGroups.map(({ size }) => size?.trim()).filter((value): value is string => Boolean(value)),
    currencies,
    currency,
    priceRange: priceRange && priceRange._min.price !== null && priceRange._max.price !== null
      ? { min: priceRange._min.price.toFixed(2), max: priceRange._max.price.toFixed(2) }
      : null,
  };
}
