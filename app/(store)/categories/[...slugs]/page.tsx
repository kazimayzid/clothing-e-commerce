import type { Metadata } from "next";
import { notFound } from "next/navigation";
import StorefrontProductListing from "@/components/product/StorefrontProductListing";
import { matchCategorySlugPath } from "@/lib/category-tree";
import { getAllCategoryRecords } from "@/lib/product-category-service";
import type { ListingSearchParams } from "@/lib/storefront-listing-state";

type Props = { params: Promise<{ slugs: string[] }>; searchParams: Promise<ListingSearchParams> };

export async function generateMetadata({ params }: Pick<Props, "params">): Promise<Metadata> {
  const { slugs } = await params;
  const categories = await getAllCategoryRecords();
  const match = matchCategorySlugPath(slugs, categories);
  if (!match) return { title: "Category not found | LuneCraft" };
  return {
    title: `${match.category.name} | LuneCraft`,
    description: match.category.description ?? `Shop ${match.category.name} at LuneCraft.`,
  };
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const [{ slugs }, categories] = await Promise.all([params, getAllCategoryRecords()]);
  const match = matchCategorySlugPath(slugs, categories);
  if (!match) notFound();
  return <StorefrontProductListing searchParams={searchParams} category={match.category} categoryTrailItems={match.path} categoryRoute />;
}
