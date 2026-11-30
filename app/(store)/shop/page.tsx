import StorefrontProductListing from "@/components/product/StorefrontProductListing";
import type { ListingSearchParams } from "@/lib/storefront-listing-state";

export default function ShopPage({ searchParams }: { searchParams: Promise<ListingSearchParams> }) {
  return <StorefrontProductListing searchParams={searchParams} />;
}
