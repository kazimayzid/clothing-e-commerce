"use client";

import { useRouter } from "next/navigation";
import Button from "../shared/Button";
import { useCart } from "@/contexts/cartContext";
import type { CartItem } from "@/types/cart";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";

export default function BuyNow({ item, available }: { item: CartItem; available: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [alreadyAdded, setAlreadyAdded] = useState(false);
  const { addItem, source } = useCart();
  useEffect(() => {
    if (!alreadyAdded) return;
    const timer = window.setTimeout(() => setAlreadyAdded(false), 1600);
    return () => window.clearTimeout(timer);
  }, [alreadyAdded]);

  const handleBuyNow = async () => {
    if (!available || busy) return;
    setBusy(true);
    try {
      const result = await addItem(item);
      if (result === "already-added") {
        setAlreadyAdded(true);
        return;
      }
      router.push("/checkout");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not verify this product option.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button
      type="button"
      onClick={() => void handleBuyNow()}
      disabled={!available || busy || source === "loading"}
      className="bg-amber-400 text-black border border-amber-500 hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {!available ? "Unavailable" : busy || source === "loading" ? "Checking stock…" : alreadyAdded ? <><Check className="mr-2 inline size-4" />Already added</> : "Buy Now with 1-Click"}
    </Button>
  );
}
