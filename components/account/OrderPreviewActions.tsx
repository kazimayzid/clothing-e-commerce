"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowLeft, LoaderCircle, Truck } from "lucide-react";
import { toast } from "sonner";

export default function OrderPreviewActions({ orderId, canTrack, canCancel = false }: { orderId: string; canTrack: boolean; canCancel?: boolean }) {
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  async function cancelOrder() {
    if (lock.current) return;
    if (!window.confirm("Cancel this pending order? Reserved stock will be released.")) return;
    lock.current = true; setBusy(true);
    try {
      const response = await fetch(`/api/v1/customer/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST", credentials: "same-origin", cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Could not cancel this order.");
      toast.success("Order cancelled and reserved stock released.");
      window.location.reload();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Could not cancel this order."); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="space-y-2"><Link href="/account/orders" className="inline-flex min-h-10 w-full items-center justify-center gap-2 border border-stone-300 px-3 text-[10px] font-medium text-stone-700 transition hover:border-stone-900 hover:text-stone-950"><ArrowLeft className="size-3.5" />Back to orders</Link>{canTrack && <a href="#tracking" className="inline-flex min-h-10 w-full items-center justify-center gap-2 bg-stone-900 px-3 text-[10px] font-medium text-white transition hover:bg-stone-700"><Truck className="size-3.5" />View order status</a>}{canCancel && <button type="button" disabled={busy} aria-busy={busy} onClick={() => void cancelOrder()} className="inline-flex min-h-10 w-full items-center justify-center gap-2 border border-rose-200 px-3 text-[10px] font-medium text-rose-700 transition hover:bg-rose-50 disabled:opacity-50">{busy && <LoaderCircle className="size-3.5 animate-spin" />}{busy ? "Cancelling…" : "Cancel order"}</button>}</div>;
}
