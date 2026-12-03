"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { Heart, LoaderCircle, MapPin, PackageCheck, Settings2, UserRound } from "lucide-react";
import { useEffect, useRef } from "react";
import type { LucideIcon } from "lucide-react";

const links = [
  { href: "/account", label: "Overview", icon: UserRound },
  { href: "/account/orders", label: "My Orders", icon: PackageCheck },
  { href: "/account/wishlist", label: "My Wishlist", icon: Heart },
  { href: "/account/addresses", label: "Addresses", icon: MapPin },
  { href: "/account/profile", label: "Profile Settings", icon: Settings2 },
];

function isActive(pathname: string, href: string) {
  if (href === "/account") return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function AccountNavigation() {
  const pathname = usePathname();

  return (
    <>
      <aside className="hidden lg:block">
        <p className="mb-3 px-3 text-[10px] font-semibold tracking-[0.2em] text-stone-400">YOUR ACCOUNT</p>
        <nav aria-label="Customer account" className="space-y-1">
          {links.map(({ href, label, icon: Icon }) => {
            const active = isActive(pathname, href);
            return (
              <AccountNavigationLink key={href} href={href} label={label} active={active} icon={Icon} />
            );
          })}
        </nav>
        <div className="mt-8 border-t border-stone-200 px-3 pt-5">
          <p className="text-[10px] leading-5 text-stone-400">Need a hand with an order?</p>
          <Link href="/contact" className="mt-1 inline-block text-xs text-stone-700 underline decoration-stone-300 underline-offset-4 hover:text-stone-950">Contact our team</Link>
        </div>
      </aside>

      <nav aria-label="Customer account" className="-mx-4 mb-6 overflow-x-auto border-b border-stone-200 px-4 lg:hidden">
        <div className="flex w-max min-w-full gap-5 sm:gap-7">
          {links.map(({ href, label }) => {
            const active = isActive(pathname, href);
            return (
              <AccountNavigationLink key={href} href={href} label={label} active={active} mobile />
            );
          })}
        </div>
      </nav>
    </>
  );
}

function AccountNavigationLink({
  href,
  label,
  active,
  icon: Icon,
  mobile = false,
}: {
  href: string;
  label: string;
  active: boolean;
  icon?: LucideIcon;
  mobile?: boolean;
}) {
  const pendingRef = useRef(false);

  useEffect(() => {
    if (active) pendingRef.current = false;
  }, [active]);

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (active || pendingRef.current) {
          if (pendingRef.current) event.preventDefault();
          return;
        }
        pendingRef.current = true;
      }}
      className={mobile
        ? `flex min-h-12 shrink-0 items-center border-b-2 text-xs transition-colors ${active ? "border-[#a88238] font-medium text-stone-950" : "border-transparent text-stone-500 hover:text-stone-900 has-[[aria-busy=true]]:border-[#a88238] has-[[aria-busy=true]]:font-medium has-[[aria-busy=true]]:text-stone-950"}`
        : `flex min-h-11 items-center gap-3 border-l-2 px-3 text-[13px] transition-colors ${active ? "border-[#a88238] bg-[#f5f2ec] font-medium text-stone-950" : "border-transparent text-stone-600 hover:bg-stone-50 hover:text-stone-950 has-[[aria-busy=true]]:border-[#a88238] has-[[aria-busy=true]]:bg-[#f5f2ec] has-[[aria-busy=true]]:font-medium has-[[aria-busy=true]]:text-stone-950"}`}
    >
      {Icon && !mobile && <Icon className={`size-4 ${active ? "text-[#8e6b2f]" : "text-stone-400"}`} strokeWidth={1.7} />}
      <span>{label}</span>
      <PendingIndicator
        label={label}
        mobile={mobile}
        pendingRef={pendingRef}
      />
    </Link>
  );
}

function PendingIndicator({
  label,
  mobile,
  pendingRef,
}: {
  label: string;
  mobile: boolean;
  pendingRef: { current: boolean };
}) {
  const { pending } = useLinkStatus();

  useEffect(() => {
    pendingRef.current = pending;
  }, [pending, pendingRef]);

  return (
    <span className={`flex size-4 shrink-0 items-center justify-center ${mobile ? "ml-1" : "ml-auto"}`} aria-busy={pending || undefined} aria-hidden={!pending}>
      {pending && <LoaderCircle className="size-3.5 animate-spin text-stone-400" aria-label={`Loading ${label}`} role="status" />}
    </span>
  );
}
