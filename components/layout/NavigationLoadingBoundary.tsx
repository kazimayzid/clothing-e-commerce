"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import AccountRouteLoadingSkeleton from "@/components/account/AccountRouteLoadingSkeleton";
import { CartLoadingSkeleton, CheckoutLoadingSkeleton, ListingLoadingSkeleton, ProductDetailLoadingSkeleton } from "@/components/layout/StorefrontLoadingSkeletons";
import LoadingScreen from "@/components/shared/LoadingScreen";

type PendingNavigation = { from: string; destination: string };

function routeKey(pathname: string, search: string) {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/$/, "") : pathname;
  return search ? `${normalizedPath}?${search}` : normalizedPath;
}

function NavigationCompletionObserver({ onRouteChange }: { onRouteChange: (route: string) => void }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const currentRoute = routeKey(pathname, searchParams.toString());
  const previousRoute = useRef(currentRoute);

  useEffect(() => {
    if (previousRoute.current === currentRoute) return;
    previousRoute.current = currentRoute;
    onRouteChange(currentRoute);
  }, [currentRoute, onRouteChange]);

  return null;
}

function DestinationSkeleton({ pathname }: { pathname: string }) {
  if (pathname === "/account" || pathname.startsWith("/account/")) {
    if (pathname.startsWith("/account/orders/") && pathname !== "/account/orders/") return <AccountRouteLoadingSkeleton section="order-detail" />;
    if (pathname === "/account/orders") return <AccountRouteLoadingSkeleton section="orders" />;
    if (pathname === "/account/wishlist") return <AccountRouteLoadingSkeleton section="wishlist" />;
    if (pathname === "/account/profile") return <AccountRouteLoadingSkeleton section="profile" />;
    if (pathname === "/account/addresses") return <AccountRouteLoadingSkeleton section="addresses" />;
    return <AccountRouteLoadingSkeleton />;
  }

  if (pathname === "/shop" || pathname.startsWith("/categories/")) return <ListingLoadingSkeleton />;
  if (pathname.startsWith("/products/")) return <ProductDetailLoadingSkeleton />;
  if (pathname === "/cart") return <CartLoadingSkeleton />;
  if (pathname === "/checkout") return <CheckoutLoadingSkeleton />;
  return <LoadingScreen fullScreen={false} />;
}

export default function NavigationLoadingBoundary({
  children,
}: {
  children: React.ReactNode;
}) {
  const [pending, setPending] = useState<PendingNavigation | null>(null);
  const clearPending = useCallback(() => setPending(null), []);
  const finishRouteChange = useCallback((route: string) => {
    setPending((current) => current && current.from !== route ? null : current);
  }, []);

  useEffect(() => {
    function onClickCapture(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      if (event.target.closest("button, input, select, textarea, [role='button']")) return;

      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.dataset.pageLoadingIgnore === "true" || anchor.hasAttribute("download")) return;
      if (anchor.target && anchor.target !== "_self") return;

      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;

      const from = routeKey(window.location.pathname, new URLSearchParams(window.location.search).toString());
      const target = routeKey(destination.pathname, destination.searchParams.toString());
      if (target === from) return;

      setPending({ from, destination: target });
    }

    function onPopState() {
      clearPending();
    }

    function onHashChange() {
      clearPending();
    }

    document.addEventListener("click", onClickCapture, true);
    window.addEventListener("popstate", onPopState);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      document.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [clearPending]);

  return <>
    <Suspense fallback={null}><NavigationCompletionObserver onRouteChange={finishRouteChange} /></Suspense>
    {pending
      ? <div aria-live="polite" className="min-h-[50vh]"><DestinationSkeleton pathname={pending.destination.split("?")[0] || "/"} /></div>
      : children}
  </>;
}
