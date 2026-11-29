import { PackageCheck } from "lucide-react";
import type { OrderStatus } from "@/generated/prisma/client";

const steps: { status: OrderStatus; label: string }[] = [
  { status: "PENDING", label: "Order received" },
  { status: "CONFIRMED", label: "Confirmed" },
  { status: "PROCESSING", label: "Preparing your order" },
  { status: "SHIPPED", label: "Shipped" },
  { status: "DELIVERED", label: "Delivered" },
];

export default function OrderTrackingTimeline({ status }: { status: OrderStatus }) {
  const cancelled = status === "CANCELLED" || status === "RETURNED";
  const currentIndex = steps.findIndex((step) => step.status === status);
  return <section id="tracking" className="scroll-mt-24 border border-stone-200 bg-white p-4 sm:p-6"><div className="flex items-start justify-between gap-4"><div><p className="text-[9px] tracking-[0.18em] text-[#9b7a3b]">ORDER JOURNEY</p><h2 className="mt-1 font-serif text-xl text-stone-900">Order status</h2></div><PackageCheck className="mt-1 size-5 text-stone-400" strokeWidth={1.6} /></div>{cancelled ? <p className="mt-4 border border-stone-200 bg-stone-50 p-3 text-[11px] leading-5 text-stone-600">This order is {status.toLowerCase()}. Contact customer support if you need help with its history.</p> : <ol className="mt-6 space-y-3">{steps.map((step, index) => <li key={step.status} className={`flex items-center gap-3 text-xs ${index <= currentIndex ? "text-stone-900" : "text-stone-400"}`}><span className={`size-2.5 rounded-full ${index === currentIndex ? "bg-[#a88238] ring-4 ring-[#f5f2ec]" : index < currentIndex ? "bg-stone-800" : "border border-stone-300"}`} /><span>{step.label}{index === currentIndex && <span className="ml-2 text-[9px] uppercase tracking-widest text-[#9b7a3b]">Current</span>}</span></li>)}</ol>}<p className="mt-5 border-t border-stone-100 pt-4 text-[9px] leading-4 text-stone-400">Carrier tracking updates are not available until a tracking integration is configured.</p></section>;
}
