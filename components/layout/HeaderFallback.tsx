import Container from "@/components/layout/Container";

export default function HeaderFallback() {
  return <div aria-hidden="true" className="sticky top-0 z-40 w-full border-b border-border/10 bg-background/80 backdrop-blur-md">
    <Container><div className="flex h-14 items-center justify-between"><div className="size-8 motion-safe:animate-pulse rounded-sm bg-stone-100" /><div className="hidden gap-6 md:flex">{[0, 1].map((item) => <div key={item} className="h-3 w-14 motion-safe:animate-pulse rounded-sm bg-stone-100" />)}</div><div className="flex gap-2">{[0, 1, 2].map((item) => <div key={item} className="size-8 motion-safe:animate-pulse rounded-full bg-stone-100" />)}</div></div></Container>
  </div>;
}
