"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Lock, MapPin } from "lucide-react";
import { toast } from "sonner";
import { useCart } from "@/contexts/cartContext";
import { authClient } from "@/lib/auth-client";
import CouponApplication from "@/components/checkout/CouponApplication";

type AddressValues = { name: string; phone: string; country: string; city: string; postalCode: string; addressLine1: string; addressLine2: string; state: string };
type SavedAddress = Omit<AddressValues, "name"> & { id: string; label: string; fullName: string; isDefault: boolean };
type CheckoutConfig = { shippingAmount: string } | null;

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

function formatMoney(amount: number, currency: string) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount);
}

function CheckoutFormFields({ config, user }: { config: CheckoutConfig; user: { id: string; name: string; email: string } | null }) {
  const router = useRouter();
  const cart = useCart();
  const [email, setEmail] = useState(user?.email ?? "");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState(user?.name ?? "");
  const [address, setAddress] = useState<AddressValues>({ name: user?.name ?? "", phone: "", country: "", city: "", postalCode: "", addressLine1: "", addressLine2: "", state: "" });
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [addressError, setAddressError] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkoutError, setCheckoutError] = useState("");
  const items = cart.items;
  const currencies = [...new Set(items.map((item) => (item.currency ?? "").trim().toUpperCase()).filter(Boolean))];
  const currency = currencies[0] ?? "GBP";
  const subtotal = items.reduce((total, item) => total + item.price * item.quantity, 0);
  const shippingAmount = config ? Number(config.shippingAmount) : 0;
  const total = subtotal + shippingAmount;
  const couponQuote = cart.couponQuote?.valid ? cart.couponQuote : null;
  const displayedSubtotal = couponQuote?.summary.subtotal ?? subtotal;
  const displayedShipping = couponQuote?.summary.shippingAmount ?? shippingAmount;
  const displayedTotal = couponQuote?.summary.total ?? total;
  const signedIn = Boolean(user);
  const unavailable = items.some((item) => !item.variantId || item.isAvailable === false);

  useEffect(() => {
    if (!signedIn || cart.source !== "database") return;
    const controller = new AbortController();
    void fetch("/api/v1/customer/addresses", { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body: unknown = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Saved addresses are unavailable.");
        if (!body || typeof body !== "object" || !("addresses" in body) || !Array.isArray(body.addresses)) return [];
        return body.addresses as SavedAddress[];
      })
      .then((addresses) => {
        setSavedAddresses(addresses);
        const defaultAddress = addresses.find((entry) => entry.isDefault) ?? addresses[0];
        if (!defaultAddress) return;
        setSelectedAddressId(defaultAddress.id);
        setAddress({ name: defaultAddress.fullName, phone: defaultAddress.phone, country: defaultAddress.country, city: defaultAddress.city, postalCode: defaultAddress.postalCode, addressLine1: defaultAddress.addressLine1, addressLine2: defaultAddress.addressLine2 ?? "", state: defaultAddress.state ?? "" });
        setPhone(defaultAddress.phone);
      })
      .catch((error: unknown) => {
        if (error instanceof Error && error.name !== "AbortError") setAddressError(error.message);
      });
    return () => controller.abort();
  }, [cart.source, signedIn]);

  function setAddressField(field: keyof AddressValues, value: string) {
    setSelectedAddressId("");
    setAddress((current) => ({ ...current, [field]: value }));
  }

  function selectSavedAddress(id: string) {
    setSelectedAddressId(id);
    const saved = savedAddresses.find((entry) => entry.id === id);
    if (!saved) return;
    setAddress({ name: saved.fullName, phone: saved.phone, country: saved.country, city: saved.city, postalCode: saved.postalCode, addressLine1: saved.addressLine1, addressLine2: saved.addressLine2 ?? "", state: saved.state ?? "" });
    setPhone(saved.phone);
  }

  async function submitCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setCheckoutError("");
    try {
      const lines = items.map(({ variantId, quantity }) => ({ variantId, quantity }));
      const request = {
        contactName: name,
        contactEmail: email,
        contactPhone: phone,
        ...(cart.couponCode ? { couponCode: cart.couponCode } : {}),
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
      setCheckoutError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  const fieldClass = "mt-1.5 w-full border border-neutral-300 bg-white px-3 py-2.5 text-xs text-neutral-900 outline-none focus:border-neutral-700 disabled:bg-neutral-100";
  if (cart.isLoading) return <main className="mx-auto flex min-h-[50vh] max-w-6xl items-center justify-center px-4 py-12 text-sm text-neutral-500">Loading secure checkout…</main>;

  return <main className="mx-auto grid w-full max-w-7xl flex-grow gap-8 px-4 py-8 md:px-8 md:py-14 lg:grid-cols-[minmax(0,1fr)_minmax(340px,440px)] lg:gap-12">
    <section>
      <Link href="/cart" className="mb-5 inline-flex items-center gap-2 text-xs text-neutral-600 underline underline-offset-4"><ArrowLeft className="size-4" />Back to your bag</Link>
      <h1 className="font-serif text-3xl tracking-tight text-neutral-900 md:text-4xl">Checkout</h1>
      {items.length === 0 ? <div className="mt-8 border-t border-neutral-200 py-10"><p className="text-sm text-neutral-600">Your bag is empty.</p><Link href="/shop" className="mt-4 inline-flex bg-neutral-900 px-5 py-3 text-xs font-semibold uppercase tracking-widest text-white">Explore products</Link></div> : <form onSubmit={(event) => void submitCheckout(event)} className="mt-8 flex flex-col gap-7 border-t border-neutral-200 pt-7">
        <section aria-labelledby="contact-heading" className="grid gap-4 sm:grid-cols-2">
          <h2 id="contact-heading" className="font-serif text-xl text-neutral-900 sm:col-span-2">Contact information</h2>
          <label className="text-[10px] font-medium text-neutral-500">Full name<input className={fieldClass} required autoComplete="name" maxLength={200} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label className="text-[10px] font-medium text-neutral-500">Email address<input className={fieldClass} required type="email" autoComplete="email" maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} readOnly={signedIn} /></label>
          <label className="text-[10px] font-medium text-neutral-500 sm:col-span-2">Phone number<input className={fieldClass} required type="tel" autoComplete="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} /></label>
        </section>
        <section aria-labelledby="shipping-heading" className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><h2 id="shipping-heading" className="font-serif text-xl text-neutral-900">Shipping address</h2>{savedAddresses.length > 0 && <label className="mt-3 block text-[10px] font-medium text-neutral-500">Use a saved address<select value={selectedAddressId} onChange={(event) => selectSavedAddress(event.target.value)} className={fieldClass}><option value="">Enter a different address</option>{savedAddresses.map((saved) => <option key={saved.id} value={saved.id}>{saved.label[0] + saved.label.slice(1).toLowerCase()} · {saved.addressLine1}, {saved.city}{saved.isDefault ? " (Default)" : ""}</option>)}</select></label>}</div>
          {addressError && <p role="status" className="text-xs text-neutral-500 sm:col-span-2">Saved addresses could not be loaded. You can enter the address below.</p>}
          <label className="text-[10px] font-medium text-neutral-500 sm:col-span-2">Address line 1<input className={fieldClass} required autoComplete="address-line1" maxLength={250} value={address.addressLine1} onChange={(event) => setAddressField("addressLine1", event.target.value)} /></label>
          <label className="text-[10px] font-medium text-neutral-500 sm:col-span-2">Address line 2 (optional)<input className={fieldClass} autoComplete="address-line2" maxLength={250} value={address.addressLine2} onChange={(event) => setAddressField("addressLine2", event.target.value)} /></label>
          <label className="text-[10px] font-medium text-neutral-500">City<input className={fieldClass} required autoComplete="address-level2" maxLength={100} value={address.city} onChange={(event) => setAddressField("city", event.target.value)} /></label>
          <label className="text-[10px] font-medium text-neutral-500">Postal code<input className={fieldClass} required autoComplete="postal-code" maxLength={30} value={address.postalCode} onChange={(event) => setAddressField("postalCode", event.target.value)} /></label>
          <label className="text-[10px] font-medium text-neutral-500">State / region<input className={fieldClass} autoComplete="address-level1" maxLength={100} value={address.state} onChange={(event) => setAddressField("state", event.target.value)} /></label>
          <label className="text-[10px] font-medium text-neutral-500">Country<input className={fieldClass} required autoComplete="country-name" maxLength={100} value={address.country} onChange={(event) => setAddressField("country", event.target.value)} /></label>
        </section>
        {checkoutError && <p role="alert" className="border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-800">{checkoutError}</p>}
        {unavailable && <p role="alert" className="border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">One or more cart options are unavailable. Update the bag before placing your order.</p>}
        {!config && <p role="alert" className="border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Checkout is temporarily unavailable because shipping settings are not configured.</p>}
        {currencies.length > 1 && <p role="alert" className="border border-rose-200 bg-rose-50 p-3 text-xs leading-5 text-rose-800">All items in an order must use the same currency. Update your bag to continue.</p>}
        <button type="submit" disabled={items.length === 0 || busy || !config || currencies.length !== 1 || unavailable || cart.source === "blocked" || cart.source === "error" || Boolean(cart.couponCode && !couponQuote)} className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 bg-neutral-900 px-6 py-4 text-xs font-bold uppercase tracking-widest text-white transition-colors hover:bg-neutral-800 disabled:cursor-not-allowed disabled:bg-neutral-300">{busy ? "Placing order…" : "Place order · Pay later"}<ArrowRight className="size-4" /></button>
        <p className="flex items-center justify-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-500"><Lock className="size-3.5" />No payment is collected in this release</p>
      </form>}
    </section>
    <aside className="h-fit border border-neutral-200 bg-neutral-50/70 p-5 shadow-sm sm:p-7 lg:sticky lg:top-28">
      <h2 className="font-serif text-2xl text-neutral-900">Order summary</h2>
      <CouponApplication />
      {items.length > 0 && <div className="mt-5 flex max-h-[42vh] flex-col gap-4 overflow-y-auto border-y border-neutral-200 py-5">{items.map((item) => <div key={item.id} className="flex gap-3"><div className="relative size-16 shrink-0 overflow-hidden rounded bg-neutral-100"><Image src={item.imageSrc} alt={item.title} fill sizes="64px" className="object-cover" /></div><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium text-neutral-900">{item.title}</p><p className="mt-1 text-[10px] text-neutral-500">{item.variant} · Qty {item.quantity}</p></div><span className="shrink-0 text-xs font-medium text-neutral-900">{formatMoney(item.price * item.quantity, item.currency ?? currency)}</span></div>)}</div>}
      <div className="mt-5 flex flex-col gap-3 text-xs text-neutral-600"><div className="flex justify-between gap-3"><span>Subtotal</span><span>{currencies.length > 1 ? "Mixed currencies" : formatMoney(displayedSubtotal, currency)}</span></div>{couponQuote?.discountType === "FREE_SHIPPING" && couponQuote.summary.shippingAmount !== null && couponQuote.summary.shippingDiscount !== null && <div className="flex justify-between gap-3"><span>Shipping before coupon</span><span>{formatMoney(couponQuote.summary.shippingAmount + couponQuote.summary.shippingDiscount, couponQuote.summary.currency)}</span></div>}{couponQuote && couponQuote.summary.discountAmount > 0 && <div className="flex justify-between gap-3 text-emerald-800"><span>{couponQuote.discountType === "FREE_SHIPPING" ? "Shipping waived" : `Coupon · ${couponQuote.code}`}</span><span>−{formatMoney(couponQuote.summary.discountAmount, couponQuote.summary.currency)}</span></div>}<div className="flex justify-between gap-3"><span>{couponQuote?.discountType === "FREE_SHIPPING" ? "Shipping after coupon" : "Shipping"}</span><span>{config ? formatMoney(displayedShipping, currency) : "Calculated at checkout"}</span></div></div>
      <div className="mt-5 flex items-baseline justify-between gap-3 border-t border-neutral-200 pt-5"><span className="text-xs font-bold uppercase tracking-widest text-neutral-900">Total</span><span className="font-serif text-2xl font-bold text-neutral-900">{config && currencies.length <= 1 ? formatMoney(displayedTotal, currency) : "—"}</span></div>
      {signedIn && savedAddresses.length === 0 && !addressError && <p className="mt-4 flex items-center gap-1.5 text-[10px] text-neutral-500"><MapPin className="size-3.5" />Add or manage saved addresses in your account.</p>}
    </aside>
  </main>;
}

export default function CheckoutForm({ config }: { config: CheckoutConfig }) {
  const session = authClient.useSession();
  if (session.isPending) return <main className="mx-auto flex min-h-[50vh] max-w-6xl items-center justify-center px-4 py-12 text-sm text-neutral-500">Loading secure checkout…</main>;
  const user = session.data?.user ? { id: session.data.user.id, name: session.data.user.name, email: session.data.user.email } : null;
  return <CheckoutFormFields key={user?.id ?? "guest"} config={config} user={user} />;
}
