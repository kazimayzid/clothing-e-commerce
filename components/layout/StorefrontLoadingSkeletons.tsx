import Container from "@/components/layout/Container";

function Block({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`motion-safe:animate-pulse rounded-sm bg-stone-100 ${className}`} />;
}

export function ListingLoadingSkeleton() {
  return <Container><div role="status" aria-label="Loading products" aria-busy="true" className="py-8">
    <Block className="mb-6 h-3 w-48" />
    <Block className="mb-3 h-9 w-56 max-w-full" />
    <Block className="mb-7 h-3 w-80 max-w-full" />
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center"><Block className="h-11 w-full sm:max-w-lg" /><Block className="h-11 w-full sm:w-28" /></div>
    <div className="grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="hidden space-y-5 lg:block"><Block className="h-5 w-24" />{[0, 1, 2, 3].map((item) => <div key={item} className="space-y-3 border-b border-stone-100 pb-5"><Block className="h-3 w-28" /><Block className="h-8 w-full" /><Block className="h-3 w-4/5" /></div>)}</aside>
      <div><div className="mb-4 flex justify-between"><Block className="h-3 w-32" /><Block className="h-8 w-28" /></div><div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, item) => <div key={item}><Block className="aspect-[3/4]" /><Block className="mt-3 h-3 w-4/5" /><Block className="mt-2 h-3 w-1/3" /></div>)}</div></div>
    </div>
    <span className="sr-only">Loading product listing…</span>
  </div></Container>;
}

export function CartLoadingSkeleton() {
  return <Container><div role="status" aria-label="Loading your bag" aria-busy="true" className="flex min-h-[55vh] flex-col gap-8 py-8 lg:flex-row lg:py-16">
    <section className="min-w-0 flex-1"><Block className="mb-7 h-9 w-48" /><div className="space-y-4">{[0, 1, 2].map((item) => <div key={item} className="flex gap-4 border-b border-stone-100 pb-4"><Block className="size-24 shrink-0 sm:size-28" /><div className="flex-1 space-y-3 py-2"><Block className="h-4 w-2/3" /><Block className="h-3 w-1/3" /><Block className="h-8 w-28" /></div><Block className="h-4 w-16" /></div>)}</div></section>
    <aside className="h-fit w-full space-y-5 border border-stone-200 bg-stone-50/70 p-6 lg:w-5/12 xl:w-1/3"><Block className="h-7 w-40" /><Block className="h-10 w-full" /><div className="space-y-4 border-t border-stone-200 pt-5">{[0, 1, 2, 3].map((item) => <Block key={item} className="h-4 w-full" />)}</div><Block className="h-12 w-full" /></aside>
    <span className="sr-only">Loading your bag…</span>
  </div></Container>;
}

export function CheckoutLoadingSkeleton() {
  return <Container><div role="status" aria-label="Loading checkout" aria-busy="true" className="grid min-h-[60vh] gap-8 py-8 md:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(340px,440px)] lg:gap-12">
    <section><Block className="mb-5 h-3 w-32" /><Block className="mb-8 h-10 w-52" /><div className="space-y-8 border-t border-stone-200 pt-7">{[0, 1, 2].map((section) => <div key={section} className="grid grid-cols-2 gap-4"><Block className="col-span-2 h-6 w-48" /><Block className="h-11 w-full" /><Block className="h-11 w-full" /><Block className="col-span-2 h-11 w-full" /></div>)}</div></section>
    <aside className="h-fit space-y-5 border border-stone-200 bg-stone-50/70 p-5 sm:p-7"><Block className="h-7 w-44" /><Block className="h-10 w-full" /><div className="space-y-4 border-y border-stone-200 py-5">{[0, 1, 2].map((item) => <div key={item} className="flex gap-3"><Block className="size-16 shrink-0" /><div className="flex-1 space-y-2"><Block className="h-3 w-4/5" /><Block className="h-3 w-2/5" /></div></div>)}</div><div className="space-y-4">{[0, 1, 2, 3].map((item) => <Block key={item} className="h-4 w-full" />)}</div></aside>
    <span className="sr-only">Loading checkout…</span>
  </div></Container>;
}

export function ProductDetailLoadingSkeleton() {
  return <Container>
    <div className="grid grid-cols-1 gap-8 py-8 lg:grid-cols-2 lg:gap-12" role="status" aria-label="Loading product details">
      <Block className="col-span-full h-3 w-48" />
      <div className="flex flex-col gap-4 lg:flex-row">
        <div className="order-2 flex w-full gap-3 overflow-hidden pb-1 lg:order-1 lg:w-24 lg:flex-col">
          {Array.from({ length: 4 }, (_, item) => <Block key={item} className="size-20 shrink-0 sm:size-24" />)}
        </div>
        <Block className="order-1 h-100 w-full sm:h-120 lg:order-2 lg:h-140" />
      </div>
      <div className="flex flex-col">
        <Block className="mb-6 h-3 w-2/5" /><Block className="mb-3 h-9 w-4/5" /><Block className="mb-6 h-4 w-1/3" /><Block className="mb-4 h-8 w-1/2" />
        <div className="mb-6 space-y-2"><Block className="h-3 w-full" /><Block className="h-3 w-11/12" /><Block className="h-3 w-3/4" /></div>
        <Block className="mb-3 h-4 w-24" /><div className="mb-6 flex gap-3">{Array.from({ length: 4 }, (_, item) => <Block key={item} className="size-7 rounded-full" />)}</div>
        <Block className="mb-3 h-4 w-20" /><div className="mb-6 flex gap-2">{Array.from({ length: 4 }, (_, item) => <Block key={item} className="h-10 w-14" />)}</div>
        <Block className="mb-4 h-3 w-1/3" /><Block className="h-12 w-full" />
      </div>
      <hr className="col-span-full border-stone-200" />
      <Block className="col-span-full h-7 w-64" />
      <div className="col-span-full my-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, item) => <div key={item}><Block className="aspect-[3/4]" /><Block className="mt-3 h-3 w-3/4" /><Block className="mt-2 h-3 w-1/3" /></div>)}</div>
      <span className="sr-only">Loading product details…</span>
    </div>
  </Container>;
}
