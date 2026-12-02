import type { CustomerOrderView } from "@/lib/customer-order-view";
import { formatCustomerPrice } from "@/lib/customer-format";

export default function OrderPriceSummary({ order }: { order: CustomerOrderView }) {
  return <section className="border border-stone-200 bg-white p-4 sm:p-5"><h2 className="font-serif text-lg text-stone-900">Price summary</h2><dl className="mt-5 space-y-3 text-[11px]"><div className="flex justify-between gap-3 text-stone-500"><dt>Subtotal</dt><dd>{formatCustomerPrice(order.subtotal, order.currency)}</dd></div><div className="flex justify-between gap-3 text-stone-500"><dt>Shipping</dt><dd>{order.shippingFee ? formatCustomerPrice(order.shippingFee, order.currency) : "Complimentary"}</dd></div>{order.tax > 0 && <div className="flex justify-between gap-3 text-stone-500"><dt>Historical tax</dt><dd>{formatCustomerPrice(order.tax, order.currency)}</dd></div>}<div className="flex justify-between gap-3 border-t border-stone-200 pt-4 text-sm font-medium text-stone-900"><dt>Order total</dt><dd>{formatCustomerPrice(order.total, order.currency)}</dd></div></dl></section>;
}
