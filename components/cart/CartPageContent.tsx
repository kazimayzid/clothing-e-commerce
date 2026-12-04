"use client";

import { toast } from "sonner";
import { useCart } from "@/contexts/cartContext";
import YourBag from "@/components/cart/YourBag";
import OrderSummary from "@/components/cart/OrderSummary";

export default function CartPageContent({ configuredShippingAmount }: { configuredShippingAmount: number | null }) {
  const {
    items,
    pendingGuestItems,
    source,
    isLoading,
    error,
    changeQuantity,
    removeItem,
    removePendingGuestItem,
    clearCart,
    refresh,
  } = useCart();

  async function run(action: () => Promise<void>) {
    try {
      await action();
    } catch (actionError) {
      toast.error(actionError instanceof Error ? actionError.message : "Could not update your bag.");
    }
  }

  if (isLoading) {
    return <main className="flex min-h-[50vh] items-center justify-center px-4 py-12 text-sm text-neutral-500">Loading your bag...</main>;
  }

  if (source === "blocked" || source === "error") {
    return <main className="mx-auto flex min-h-[50vh] max-w-xl flex-col items-center justify-center px-4 py-12 text-center">
      <p className="text-sm text-neutral-600">{error ?? "Your cart is unavailable right now."}</p>
      {source === "error" && <button type="button" onClick={() => void run(refresh)} className="mt-4 rounded bg-neutral-900 px-4 py-2 text-sm text-white">Try again</button>}
    </main>;
  }

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-grow flex-col gap-8 px-4 py-8 md:px-8 md:py-16 lg:flex-row lg:gap-12">
      <YourBag
        items={items}
        pendingGuestItems={pendingGuestItems}
        onRemove={(id) => run(() => removeItem(id))}
        onRemovePending={removePendingGuestItem}
        onUpdateQuantity={(id, delta) => run(() => changeQuantity(id, delta))}
        onClear={() => run(clearCart)}
      />
      <OrderSummary items={items} configuredShippingAmount={configuredShippingAmount} />
    </main>
  );
}
