"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Lock } from "lucide-react";
import { toast } from "sonner";
import type { CartItem } from "@/types/cart";
import { useCart } from "@/contexts/cartContext";
import { authClient } from "@/lib/auth-client";

type AddressValues = { name: string; phone: string; country: string; city: string; postalCode: string; addressLine1: string; addressLine2: string; state: string };

async function checkoutKey(fingerprint: string) {
  const bytes = new TextEncoder().encode(fingerprint);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const key = [...new Uint8Array(digest)].map((part) => part.toString(16).padStart(2, "0")).join("");
  const storageKey = `lc-checkout-id:${key}`;
  const prior = sessionStorage.getItem(storageKey);
  if (prior) return prior;
  const created = crypto.randomUUID();
  sessionStorage.setItem(storageKey, created);
  return created;
}

export default function OrderSummary({ items }: { items: CartItem[] }) {
  const router = useRouter();
  const session = authClient.useSession();
  const cart = useCart();
  const [email, setEmail] = useState(session.data?.user.email ?? "");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState(session.data?.user.name ?? "");
  const [address, setAddress] = useState<AddressValues>({ name: session.data?.user.name ?? "", phone: "", country: "", city: "", postalCode: "", addressLine1: "", addressLine2: "", state: "" });
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const currencies = [...new Set(items.map((item) => (item.currency ?? "").trim().toUpperCase()).filter(Boolean))];
  const currency = currencies[0] ?? "GBP";
  const subtotal = items.reduce((total, item) => total + item.price * item.quantity, 0);
  const subtotalLabel = currencies.length > 1 ? "Mixed currencies" : new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(subtotal);
  const signedIn = Boolean(session.data?.user);

  function setAddressField(field: keyof AddressValues, value: string) { setAddress((current) => ({ ...current, [field]: value })); }

  async function submitCheckout(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setCheckoutError("");
    try {
      const lines = items.map(({ variantId, quantity }) => ({ variantId, quantity }));
      const request = {
        contactName: name,
        contactEmail: email,
        contactPhone: phone,
        shipping: { name: address.name || name, phone: address.phone || phone, country: address.country, city: address.city, postalCode: address.postalCode, addressLine1: address.addressLine1, addressLine2: address.addressLine2 || null, state: address.state || null },
        items: lines,
      };
      const fingerprint = JSON.stringify({ ...request, lines: signedIn ? "database-cart" : lines });
      const idempotencyKey = await checkoutKey(fingerprint);
      if (!signedIn) {
        const sessionResponse = await fetch("/api/v1/guest-checkout/session", { method: "POST", credentials: "same-origin", cache: "no-store" });
        const sessionBody: unknown = await sessionResponse.json().catch(() => null);
        if (!sessionResponse.ok) throw new Error(typeof sessionBody === "object" && sessionBody && "error" in sessionBody && typeof sessionBody.error === "string" ? sessionBody.error : "Could not start secure guest checkout.");
      }
      const response = await fetch("/api/v1/checkout", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...request, idempotencyKey }) });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : `Checkout failed (${response.status}).`);
      if (typeof body !== "object" || !body || !("order" in body) || typeof body.order !== "object" || !body.order || !("id" in body.order) || !("orderNumber" in body.order)) throw new Error("Checkout returned an invalid order response.");
      const order = body.order as { id: string; orderNumber: string };
      await cart.clearCart();
      if (signedIn) router.push(`/account/orders/${encodeURIComponent(order.id)}`);
      else router.push(`/guest-orders/${encodeURIComponent(order.orderNumber)}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Checkout could not be completed.";
      setCheckoutError(message); toast.error(message);
    } finally { setBusy(false); }
  }

  const fieldClass = "w-full border border-neutral-300 bg-white px-3 py-2.5 text-xs text-neutral-900 outline-none focus:border-neutral-700";
  return <section className="relative w-full lg:w-5/12 xl:w-1/3"><div className="sticky top-28 border border-neutral-200 bg-neutral-50/70 p-6 shadow-sm md:p-8"><h2 className="mb-6 font-serif text-2xl text-neutral-900">Order Summary</h2><div className="mb-6 flex flex-col gap-3 border-b border-neutral-200 pb-6 text-sm text-neutral-800"><div className="flex justify-between"><span className="text-neutral-500">Subtotal</span><span className="font-medium">{subtotalLabel}</span></div><div className="flex justify-between"><span className="text-neutral-500">Shipping &amp; tax</span><span className="text-xs text-neutral-600">Calculated securely at checkout</span></div></div><div className="mb-6 flex items-baseline justify-between"><span className="text-xs font-bold uppercase tracking-widest text-neutral-900">Items total</span><span className="font-serif text-2xl font-bold text-neutral-900">{subtotalLabel}</span></div>
    {checkoutError && <p role="alert" className="mb-4 border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-800">{checkoutError}</p>}
    <form onSubmit={(event) => void submitCheckout(event)} className="flex flex-col gap-3">
      <h3 className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500">Contact details</h3>
      <input className={fieldClass} required autoComplete="name" maxLength={200} placeholder="Full name" value={name} onChange={(event) => setName(event.target.value)} />
      <input className={fieldClass} required type="email" autoComplete="email" maxLength={320} placeholder="Email address" value={email} onChange={(event) => setEmail(event.target.value)} readOnly={signedIn} />
      <input className={fieldClass} required type="tel" autoComplete="tel" maxLength={40} placeholder="Phone number" value={phone} onChange={(event) => setPhone(event.target.value)} />
      <h3 className="mt-2 text-[10px] font-semibold uppercase tracking-widest text-neutral-500">Shipping address</h3>
      <input className={fieldClass} required autoComplete="address-line1" maxLength={250} placeholder="Address line 1" value={address.addressLine1} onChange={(event) => setAddressField("addressLine1", event.target.value)} />
      <input className={fieldClass} autoComplete="address-line2" maxLength={250} placeholder="Address line 2 (optional)" value={address.addressLine2} onChange={(event) => setAddressField("addressLine2", event.target.value)} />
      <div className="grid grid-cols-2 gap-3"><input className={fieldClass} required autoComplete="address-level2" maxLength={100} placeholder="City" value={address.city} onChange={(event) => setAddressField("city", event.target.value)} /><input className={fieldClass} required autoComplete="postal-code" maxLength={30} placeholder="Postal code" value={address.postalCode} onChange={(event) => setAddressField("postalCode", event.target.value)} /></div>
      <div className="grid grid-cols-2 gap-3"><input className={fieldClass} autoComplete="address-level1" maxLength={100} placeholder="State / region" value={address.state} onChange={(event) => setAddressField("state", event.target.value)} /><input className={fieldClass} required autoComplete="country-name" maxLength={100} placeholder="Country" value={address.country} onChange={(event) => setAddressField("country", event.target.value)} /></div>
      <button type="submit" disabled={items.length === 0 || busy || currencies.length !== 1 || cart.isLoading || session.isPending || items.some((item) => !item.variantId || item.isAvailable === false)} className="mt-3 flex w-full cursor-pointer items-center justify-center gap-2 bg-neutral-900 px-6 py-4 text-xs font-bold uppercase tracking-widest text-white transition-all hover:bg-neutral-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-neutral-300"><span>{busy ? "Placing order…" : "Place order · Pay later"}</span><ArrowRight className="size-4 transition-transform group-hover:translate-x-1" /></button>
    </form><div className="mt-5 flex items-center justify-center gap-1.5 text-neutral-500"><Lock className="size-3.5" /><span className="text-[10px] font-semibold uppercase tracking-wider">No payment is collected in this release</span></div>
  </div></section>;
}
