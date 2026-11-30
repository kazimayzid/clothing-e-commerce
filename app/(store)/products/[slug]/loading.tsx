import Container from "@/components/layout/Container";

function Placeholder({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-sm bg-stone-100 ${className}`} aria-hidden="true" />;
}

export default function ProductDetailsLoading() {
  return (
    <Container>
      <div className="grid grid-cols-1 gap-8 py-8 lg:grid-cols-2 lg:gap-12" role="status" aria-label="Loading product details">
        <div className="flex flex-col gap-4 lg:flex-row">
          <div className="order-2 flex w-full gap-3 overflow-hidden pb-1 lg:order-1 lg:w-24 lg:flex-col">
            {Array.from({ length: 4 }, (_, index) => <Placeholder key={index} className="size-20 shrink-0 sm:size-24" />)}
          </div>
          <Placeholder className="order-1 h-100 w-full sm:h-120 lg:order-2 lg:h-140" />
        </div>

        <div className="flex flex-col">
          <Placeholder className="mb-6 h-3 w-2/5" />
          <Placeholder className="mb-3 h-9 w-4/5" />
          <Placeholder className="mb-6 h-4 w-1/3" />
          <Placeholder className="mb-4 h-8 w-1/2" />
          <div className="mb-6 space-y-2">
            <Placeholder className="h-3 w-full" />
            <Placeholder className="h-3 w-11/12" />
            <Placeholder className="h-3 w-3/4" />
          </div>
          <Placeholder className="mb-3 h-4 w-24" />
          <div className="mb-6 flex gap-3">
            {Array.from({ length: 4 }, (_, index) => <Placeholder key={index} className="size-7 rounded-full" />)}
          </div>
          <Placeholder className="mb-3 h-4 w-20" />
          <div className="mb-6 flex gap-2">
            {Array.from({ length: 4 }, (_, index) => <Placeholder key={index} className="h-10 w-14" />)}
          </div>
          <Placeholder className="mb-4 h-3 w-1/3" />
          <Placeholder className="h-12 w-full" />
        </div>
      </div>

      <hr className="border-stone-200" />
      <Placeholder className="mt-5 h-7 w-64" />
      <div className="my-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 4 }, (_, index) => <div key={index}>
          <Placeholder className="aspect-[3/4]" />
          <Placeholder className="mt-3 h-3 w-3/4" />
          <Placeholder className="mt-2 h-3 w-1/3" />
        </div>)}
      </div>
      <span className="sr-only">Loading product details…</span>
    </Container>
  );
}
