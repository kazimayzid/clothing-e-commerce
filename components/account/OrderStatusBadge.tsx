import type { OrderStatus } from "@/generated/prisma/client";

const styles: Record<OrderStatus, string> = {
  PENDING: "border-amber-200 bg-amber-50 text-amber-800",
  CONFIRMED: "border-sky-200 bg-sky-50 text-sky-800",
  PROCESSING: "border-amber-200 bg-amber-50 text-amber-800",
  SHIPPED: "border-sky-200 bg-sky-50 text-sky-800",
  DELIVERED: "border-emerald-200 bg-emerald-50 text-emerald-800",
  CANCELLED: "border-stone-200 bg-stone-100 text-stone-600",
  RETURNED: "border-violet-200 bg-violet-50 text-violet-800",
};

const labels: Record<OrderStatus, string> = {
  PENDING: "Pending",
  CONFIRMED: "Confirmed",
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  RETURNED: "Returned",
};

export default function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-medium ${styles[status]}`}>{labels[status]}</span>;
}
