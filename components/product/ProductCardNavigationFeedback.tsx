"use client";

import { useLinkStatus } from "next/link";
import { useEffect, useRef } from "react";
import { LoaderCircle } from "lucide-react";

export default function ProductCardNavigationFeedback({
  active,
  onSettled,
  showOverlay = true,
}: {
  active: boolean;
  onSettled: () => void;
  showOverlay?: boolean;
}) {
  const { pending } = useLinkStatus();
  const sawPending = useRef(false);

  useEffect(() => {
    if (pending) {
      sawPending.current = true;
      return;
    }

    if (sawPending.current) {
      sawPending.current = false;
      onSettled();
    }
  }, [onSettled, pending]);

  if (!showOverlay || (!active && !pending)) return null;

  return (
    <span className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/30" aria-live="polite">
      <span role="status" className="flex items-center gap-2 text-sm font-medium text-white drop-shadow-sm">
        <LoaderCircle className="size-5 animate-spin" aria-hidden="true" />
        <span>Opening...</span>
      </span>
    </span>
  );
}
