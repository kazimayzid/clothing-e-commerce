import Image from "next/image";
import { notFound } from "next/navigation";
import { MapPin } from "lucide-react";
import AccountPageHeader from "@/components/account/AccountPageHeader";
import OrderPriceSummary from "@/components/account/OrderPriceSummary";
import OrderPreviewActions from "@/components/account/OrderPreviewActions";
import OrderStatusBadge from "@/components/account/OrderStatusBadge";
import OrderTrackingTimeline from "@/components/account/OrderTrackingTimeline";
import { formatCustomerDate, formatCustomerPrice } from "@/lib/customer-format";
import { requireCustomer } from "@/lib/dal";
import { getCustomerOrder } from "@/lib/customer-account-data";

export default async function OrderDetailsPage({ params }: PageProps<"/account/orders/[orderId]">) {
  const { orderId } = await params;
  const session = await requireCustomer();
  const order = await getCustomerOrder(session.user.id, orderId);
  if (!order) notFound();
  const itemCount = order.items.reduce((total, item) => total + item.quantity, 0);

  return <>
    <AccountPageHeader eyebrow={`ORDER PLACED ${formatCustomerDate(order.placedAt).toUpperCase()}`} title={order.number} description={`${itemCount} ${itemCount === 1 ? "item" : "items"} · Payment ${order.paymentStatus.toLowerCase()}`} aside={<OrderStatusBadge status={order.status} />} />
    <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(250px,0.7fr)]">
      <div className="min-w-0 space-y-6">
        <section className="border border-stone-200 bg-white"><div className="flex items-center justify-between gap-3 border-b border-stone-100 px-4 py-4 sm:px-5"><div><p className="text-[9px] tracking-[0.16em] text-[#9b7a3b]">IN THIS ORDER</p><h2 className="mt-1 font-serif text-lg text-stone-900">Order items</h2></div><span className="text-[10px] text-stone-400">{itemCount} total</span></div><div className="divide-y divide-stone-100">{order.items.map((item) => <div key={item.id} className="flex gap-3 p-4 sm:gap-4 sm:p-5"><div className="relative size-[76px] shrink-0 overflow-hidden bg-stone-100 sm:size-[90px]"><Image src={item.imageSrc} alt={item.name} fill sizes="90px" className="object-cover object-top" /></div><div className="flex min-w-0 flex-1 flex-col justify-between gap-3 sm:flex-row sm:items-start"><div className="min-w-0"><p className="text-xs font-medium leading-5 text-stone-900">{item.name}</p><p className="mt-1 text-[10px] text-stone-500">{item.variant}</p>{item.sku && <p className="mt-1 text-[9px] text-stone-400">SKU {item.sku}</p>}</div><div className="flex items-center justify-between gap-4 text-[10px] sm:flex-col sm:items-end sm:gap-2"><span className="text-stone-500">Qty {item.quantity}</span><span className="font-medium text-stone-900">{formatCustomerPrice(item.lineTotal, order.currency)}</span><span className="text-stone-400">{formatCustomerPrice(item.unitPrice, order.currency)} each</span></div></div></div>)}</div></section>
        <OrderTrackingTimeline status={order.status} />
        <section className="border border-stone-200 bg-white p-4 sm:p-5"><div className="flex items-center gap-2"><MapPin className="size-4 text-[#a88238]" /><h2 className="font-serif text-lg text-stone-900">Shipping information</h2></div><div className="mt-4 text-[11px] leading-5 text-stone-600"><p className="font-medium text-stone-800">{order.shipping.name}</p><p>{order.shipping.addressLine1}</p>{order.shipping.addressLine2 && <p>{order.shipping.addressLine2}</p>}<p>{[order.shipping.city, order.shipping.state, order.shipping.postalCode].filter(Boolean).join(", ")}</p><p>{order.shipping.country}</p><p className="mt-1">{order.shipping.phone}</p></div></section>
      </div>
      <aside className="space-y-4 xl:sticky xl:top-28 xl:self-start"><OrderPriceSummary order={order} /><OrderPreviewActions orderId={order.id} canTrack={!['DELIVERED', 'CANCELLED'].includes(order.status)} canCancel={order.status === "PENDING"} /></aside>
    </div>
  </>;
}
