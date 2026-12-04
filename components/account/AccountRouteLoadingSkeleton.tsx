import Container from "@/components/layout/Container";
import AccountLoadingSkeleton from "@/components/account/AccountLoadingSkeleton";
import AccountSectionSkeleton from "@/components/account/AccountSectionSkeleton";

type AccountSection = "orders" | "order-detail" | "wishlist" | "profile" | "addresses";

export default function AccountRouteLoadingSkeleton({ section }: { section?: AccountSection }) {
  return <div className="min-h-[65vh] bg-[#fbfaf8] pb-14 sm:pb-20">
    <Container className="py-7 sm:py-10 lg:py-12">
      <div aria-hidden="true" className="mb-5 h-3 w-40 motion-safe:animate-pulse bg-stone-100 sm:mb-7" />
      <div role="status" aria-label="Loading customer account" aria-busy="true" className="grid min-w-0 gap-6 lg:grid-cols-[210px_minmax(0,1fr)] lg:gap-12 xl:grid-cols-[230px_minmax(0,1fr)] xl:gap-16">
        <aside className="hidden space-y-3 lg:block"><div aria-hidden="true" className="mb-5 h-3 w-28 motion-safe:animate-pulse bg-stone-100" />{[0, 1, 2, 3, 4].map((item) => <div key={item} aria-hidden="true" className="h-11 motion-safe:animate-pulse bg-stone-100" />)}</aside>
        <div className="min-w-0"><div aria-hidden="true" className="mb-6 flex gap-5 overflow-hidden lg:hidden">{[0, 1, 2, 3].map((item) => <div key={item} className="h-10 w-24 shrink-0 motion-safe:animate-pulse bg-stone-100" />)}</div>{section ? <AccountSectionSkeleton section={section} /> : <AccountLoadingSkeleton />}</div>
      </div>
    </Container>
  </div>;
}
