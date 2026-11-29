"use client";

import Image from "next/image";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import AccountPageHeader from "@/components/account/AccountPageHeader";
import OrderStatusBadge from "@/components/account/OrderStatusBadge";
import type { CustomerOrderView } from "@/lib/customer-order-view";
import { formatCustomerDate, formatCustomerPrice } from "@/lib/customer-format";

export default function GuestOrderTracker({ orderNumber }: { orderNumber: string }) {
  const [proof, setProof] = useState("");
  const [order, setOrder] = useState<CustomerOrderView | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState("");

  const loadOrder = useCallback(async (accessProof?: string) => {
    setLoading(true);
    try {
      if (accessProof) {
        const redeemResponse = await fetch("/api/v1/guest-orders/redeem", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderNumber, proof: accessProof }) });
        const redeemed: unknown = await redeemResponse.json().catch(() => null);
        if (!redeemResponse.ok) throw new Error(typeof redeemed === "object" && redeemed && "error" in redeemed && typeof redeemed.error === "string" ? redeemed.error : "Order access could not be verified.");
        sessionStorage.removeItem(`lc-guest-order-proof:${orderNumber}`);
        setProof("");
      }
      const response = await fetch(`/api/v1/guest-orders/${encodeURIComponent(orderNumber)}`, { credentials: "same-origin", cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Order details could not be loaded.");
      if (typeof body !== "object" || !body || !("order" in body)) throw new Error("The order service returned an invalid response.");
      setOrder(body.order as CustomerOrderView);
    } catch (error) {
      setOrder(null);
      if (accessProof) setProof(accessProof);
      if (accessProof && error instanceof Error) toast.error(error.message);
    } finally { setLoading(false); }
  }, [orderNumber]);

  async function requestNewProof() {
    setRecovering(true);
    setRecoveryMessage("");
    try {
      const response = await fetch("/api/v1/guest-orders/recover", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Could not request an order access proof.");
      const message = typeof body === "object" && body && "message" in body && typeof body.message === "string" ? body.message : "If this guest order can be verified, a new access proof will be sent to the order email.";
      setRecoveryMessage(message);
      toast.success("Check the email used for this guest order.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not request an order access proof.";
      setRecoveryMessage(message);
      toast.error(message);
    } finally { setRecovering(false); }
  }

  useEffect(() => {
    void Promise.resolve().then(() => {
      const savedProof = sessionStorage.getItem(`lc-guest-order-proof:${orderNumber}`);
      return loadOrder(savedProof ?? undefined);
    });
  }, [loadOrder, orderNumber]);

  if (loading) return <div aria-busy="true" className="min-h-64 animate-pulse border border-stone-200 bg-white" />;
  if (!order) return <section className="mx-auto max-w-lg border border-stone-200 bg-white p-6"><AccountPageHeader title="Track a guest order" description={`Order ${orderNumber} is private. Enter the one-time proof sent to the order email.`} /><form onSubmit={(event) => { event.preventDefault(); void loadOrder(proof); }} className="space-y-3"><label className="block text-xs text-stone-600">Order access proof<input required minLength={43} maxLength={43} pattern="[A-Za-z0-9_-]{43}" value={proof} onChange={(event) => setProof(event.target.value)} className="mt-1.5 h-11 w-full border border-stone-200 px-3 font-mono text-xs" autoComplete="off" /></label><button disabled={loading || !proof} className="min-h-10 w-full bg-stone-900 px-4 text-xs font-medium text-white disabled:opacity-50">Verify access</button></form><div className="my-5 border-t border-stone-100" /><p className="text-xs leading-5 text-stone-600">Lost the proof or did not receive the email? Request a replacement. We will only send it if this browser has the guest checkout session for this order.</p><button type="button" onClick={() => void requestNewProof()} disabled={recovering} className="mt-3 min-h-10 w-full border border-stone-300 px-4 text-xs font-medium text-stone-800 disabled:opacity-50">{recovering ? "Requesting…" : "Resend access proof"}</button>{recoveryMessage && <p role="status" className="mt-3 text-xs leading-5 text-stone-600">{recoveryMessage}</p>}<p className="mt-4 text-[10px] leading-5 text-stone-400">Access proofs are single-use and are never placed in the page URL or returned by checkout APIs.</p></section>;

  return <><AccountPageHeader eyebrow={`GUEST ORDER · ${formatCustomerDate(order.placedAt).toUpperCase()}`} title={order.number} description={`Order updates for ${order.contactEmail}. Payment is ${order.paymentStatus.toLowerCase()}.`} aside={<OrderStatusBadge status={order.status} />} /><div className="grid gap-6 lg:grid-cols-[1fr_320px]"><section className="border border-stone-200 bg-white"><h2 className="border-b border-stone-100 p-4 font-serif text-lg">Items in your order</h2><ul className="divide-y divide-stone-100">{order.items.map((item) => <li key={item.id} className="flex gap-4 p-4"><div className="relative size-20 shrink-0 bg-stone-100"><Image src={item.imageSrc} alt={item.name} fill sizes="80px" className="object-cover" /></div><div className="min-w-0 flex-1"><p className="text-xs font-medium">{item.name}</p><p className="mt-1 text-[10px] text-stone-500">{item.variant} · Qty {item.quantity}</p><p className="mt-2 text-xs">{formatCustomerPrice(item.lineTotal, order.currency)}</p></div></li>)}</ul><div className="border-t border-stone-100 p-4 text-xs leading-5 text-stone-600"><p className="font-medium text-stone-800">Shipping to {order.shipping.name}</p><p>{order.shipping.addressLine1}{order.shipping.addressLine2 ? `, ${order.shipping.addressLine2}` : ""}</p><p>{order.shipping.city}, {order.shipping.postalCode}, {order.shipping.country}</p><p>{order.shipping.phone}</p></div></section><aside className="h-fit border border-stone-200 bg-white p-4"><h2 className="font-serif text-lg">Order total</h2><p className="mt-4 text-xl font-medium">{formatCustomerPrice(order.total, order.currency)}</p><p className="mt-2 text-[10px] text-stone-500">Includes shipping and tax.</p><p className="mt-5 border-t border-stone-100 pt-4 text-[10px] leading-5 text-stone-500">This order can be viewed in this browser for a limited time. Keep your original access proof somewhere safe if you need to redeem it again after the access window expires.</p></aside></div></>;
}
