type AccountSection = "orders" | "order-detail" | "wishlist" | "profile" | "addresses";

function Block({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`motion-safe:animate-pulse rounded-sm bg-stone-100 ${className}`} />;
}

export default function AccountSectionSkeleton({ section }: { section: AccountSection }) {
  return <div role="status" aria-label={`Loading account ${section.replace("-", " ")}`} aria-busy="true" className="min-h-72 space-y-6">
    <div className="border-b border-stone-200 pb-6"><Block className="h-3 w-24" /><Block className="mt-4 h-9 w-56 max-w-full" /><Block className="mt-3 h-3 w-72 max-w-full" /></div>
    {section === "wishlist" ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{Array.from({ length: 8 }, (_, item) => <div key={item}><Block className="aspect-[3/4]" /><Block className="mt-3 h-3 w-4/5" /><Block className="mt-2 h-3 w-1/3" /></div>)}</div>
      : section === "profile" ? <div className="space-y-6">{[0, 1, 2].map((item) => <div key={item} className="space-y-4 border border-stone-200 bg-white p-5"><Block className="h-5 w-40" /><Block className="h-10 w-full" /><Block className="h-10 w-full" /></div>)}</div>
        : section === "addresses" ? <div className="grid gap-4 sm:grid-cols-2">{[0, 1, 2, 3].map((item) => <div key={item} className="space-y-3 border border-stone-200 bg-white p-5"><Block className="h-4 w-28" /><Block className="h-3 w-full" /><Block className="h-3 w-4/5" /><Block className="h-8 w-24" /></div>)}</div>
          : section === "order-detail" ? <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">{[0, 1].map((item) => <div key={item} className="space-y-4 border border-stone-200 bg-white p-5"><Block className="h-5 w-44" /><Block className="h-20 w-full" /><Block className="h-12 w-full" /></div>)}</div>
            : <div className="space-y-3">{[0, 1, 2, 3].map((item) => <div key={item} className="flex gap-4 border border-stone-200 bg-white p-4"><Block className="size-20 shrink-0" /><div className="flex-1 space-y-3 py-2"><Block className="h-4 w-2/3" /><Block className="h-3 w-1/3" /><Block className="h-3 w-1/4" /></div></div>)}</div>}
    <span className="sr-only">Loading account content…</span>
  </div>;
}
