import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Heart, MapPin, PackageCheck, ShoppingBag, Truck } from "lucide-react";
import AccountPageHeader from "@/components/account/AccountPageHeader";
import OrderCard from "@/components/account/OrderCard";
import { requireCustomer } from "@/lib/dal";
import { getCustomerAccountOverview } from "@/lib/customer-account-data";
import { formatCustomerPrice } from "@/lib/customer-format";

export default async function AccountOverviewPage() {
  const session = await requireCustomer();
  const data = await getCustomerAccountOverview(session.user.id);
  if (!data) return null;
  const initials = data.profile.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  const summary = [
    { label: "Orders", value: data.stats.orderCount, icon: ShoppingBag, href: "/account/orders" },
    { label: "In progress", value: data.stats.activeOrderCount, icon: Truck, href: "/account/orders" },
    { label: "Delivered", value: data.stats.deliveredOrderCount, icon: PackageCheck, href: "/account/orders" },
    { label: "Wishlist", value: data.stats.wishlistCount, icon: Heart, href: "/account/wishlist" },
  ];
  return <>
    <AccountPageHeader
      eyebrow="YOUR LUNECRAFT ACCOUNT"
      title={`Welcome back, ${data.profile.name.split(" ")[0]}`}
      description="Your orders, saved pieces and account details, together in one place."
      aside={<Link href="/account/profile" className="inline-flex items-center gap-2 text-[11px] text-stone-600 transition hover:text-stone-950"><span className="flex size-9 items-center justify-center rounded-full bg-[#eee9df] font-serif text-sm text-stone-800">{initials}</span>Account details<ArrowRight className="size-3" /></Link>}
    />
    <section aria-label="Account summary" className="grid grid-cols-2 gap-3 md:grid-cols-4">
      {summary.map(({ label, value, icon: Icon, href }) => <Link key={label} href={href} className="group border border-stone-200 bg-white p-4 transition-colors hover:border-stone-400 sm:p-5"><div className="flex items-center justify-between gap-2"><p className="text-[10px] text-stone-500 sm:text-[11px]">{label}</p><Icon className="size-4 text-[#a88238]" strokeWidth={1.6} /></div><p className="mt-4 font-serif text-[26px] leading-none text-stone-900">{value}</p></Link>)}
    </section>
    <section className="mt-9 sm:mt-11">
      <div className="mb-4 flex items-end justify-between gap-3"><div><p className="text-[9px] tracking-[0.18em] text-[#9b7a3b]">YOUR PURCHASES</p><h2 className="mt-1 font-serif text-xl text-stone-900 sm:text-2xl">Recent orders</h2></div><Link href="/account/orders" className="inline-flex items-center gap-1.5 text-[10px] text-stone-600 underline decoration-stone-300 underline-offset-4 hover:text-stone-950">View all orders<ArrowRight className="size-3" /></Link></div>
      {data.recentOrders.length ? <div className="space-y-3">{data.recentOrders.map((order) => <OrderCard key={order.id} order={order} />)}</div> : <p className="border border-dashed border-stone-300 bg-white px-5 py-8 text-center text-xs text-stone-500">Your order history will appear here after you place an order.</p>}
    </section>
    <div className="mt-9 grid gap-8 border-t border-stone-200 pt-8 xl:grid-cols-[minmax(0,1.5fr)_minmax(230px,0.8fr)] sm:mt-11 sm:pt-9">
      <section><div className="mb-4 flex items-end justify-between gap-3"><div><p className="text-[9px] tracking-[0.18em] text-[#9b7a3b]">SAVED FOR LATER</p><h2 className="mt-1 font-serif text-xl text-stone-900 sm:text-2xl">Your wishlist</h2></div><Link href="/account/wishlist" className="inline-flex items-center gap-1.5 text-[10px] text-stone-600 underline decoration-stone-300 underline-offset-4 hover:text-stone-950">View wishlist<ArrowRight className="size-3" /></Link></div>
        {data.wishlistItems.length ? <div className="grid grid-cols-3 gap-2 sm:gap-3">{data.wishlistItems.map((item) => <Link key={item.id} href={`/products/${item.slug}`} className="group min-w-0"><div className="relative aspect-[4/5] overflow-hidden bg-[#f1efeb]"><Image src={item.imageSrc} alt={item.title} fill sizes="(max-width: 640px) 30vw, 20vw" className="object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]" /></div><p className="mt-2 line-clamp-1 text-[10px] text-stone-700 sm:text-xs">{item.title}</p><p className="mt-1 text-[10px] font-medium text-stone-900">{formatCustomerPrice(item.price, item.currency)}</p></Link>)}</div> : <p className="border border-dashed border-stone-300 bg-white px-5 py-8 text-center text-xs text-stone-500">Products you save will appear here.</p>}
      </section>
      {data.defaultAddress && <section className="border border-stone-200 bg-white p-4 sm:p-5"><div className="flex items-center justify-between"><p className="text-[9px] tracking-[0.16em] text-[#9b7a3b]">DEFAULT DELIVERY</p><MapPin className="size-4 text-stone-400" /></div><p className="mt-4 text-xs font-medium text-stone-900">{data.defaultAddress.fullName}</p><p className="mt-2 text-[11px] leading-5 text-stone-500">{data.defaultAddress.addressLine1}{data.defaultAddress.addressLine2 && <><br />{data.defaultAddress.addressLine2}</>}<br />{data.defaultAddress.city}{data.defaultAddress.state ? `, ${data.defaultAddress.state}` : ""} {data.defaultAddress.postalCode}<br />{data.defaultAddress.country}</p><Link href="/account/addresses" className="mt-5 inline-flex items-center gap-1.5 text-[10px] text-stone-600 underline decoration-stone-300 underline-offset-4">Manage addresses<ArrowRight className="size-3" /></Link></section>}
      {!data.defaultAddress && <section className="flex flex-col justify-center border border-stone-200 bg-white p-5"><MapPin className="size-4 text-stone-400" /><h2 className="mt-3 font-serif text-lg">Delivery details</h2><p className="mt-1 text-xs leading-5 text-stone-500">Save an address for a quicker checkout next time.</p><Link href="/account/addresses" className="mt-4 inline-flex w-fit items-center gap-1.5 text-[10px] text-stone-600 underline underline-offset-4">Add an address<ArrowRight className="size-3" /></Link></section>}
    </div>
  </>;
}
