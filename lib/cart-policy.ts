export type CartRoleScope = "ADMIN" | "CUSTOMER";

export function canProceedToCheckout(input: {
  itemCount: number;
  currencyCount: number;
  hasUnavailableItems: boolean;
  isLoading: boolean;
  couponCode: string | null;
  couponQuoteValid: boolean;
}) {
  return input.itemCount > 0
    && input.currencyCount === 1
    && !input.hasUnavailableItems
    && !input.isLoading
    && (!input.couponCode || input.couponQuoteValid);
}

export function canUseRegisteredCustomerCart(input: {
  isActive: boolean;
  scopes: readonly CartRoleScope[];
  customerStatus?: "ACTIVE" | "BLOCKED" | "DELETED" | null;
}) {
  return input.isActive
    && input.scopes.includes("CUSTOMER")
    && !input.scopes.includes("ADMIN")
    && input.customerStatus === "ACTIVE";
}

export type CartMergeDecision =
  | { kind: "apply"; targetQuantity: number; addedQuantity: number; adjusted: boolean }
  | { kind: "already-applied"; targetQuantity: number }
  | { kind: "unavailable"; reason: string }
  | { kind: "conflict"; reason: string };

export function resolveCartMergeDecision(input: {
  currentQuantity: number;
  expectedQuantity: number;
  guestQuantity: number;
  stockQuantity: number;
  isAvailable: boolean;
}): CartMergeDecision {
  const { currentQuantity, expectedQuantity, guestQuantity, stockQuantity, isAvailable } = input;

  if (!isAvailable || stockQuantity <= 0) {
    return { kind: "unavailable", reason: "This product option is no longer available." };
  }
  if (expectedQuantity < 0 || expectedQuantity > 100 || guestQuantity < 1 || guestQuantity > 100) {
    return { kind: "conflict", reason: "The cart item data is invalid. Review the item and try again." };
  }
  if (expectedQuantity > stockQuantity) {
    return { kind: "unavailable", reason: "The account cart already exceeds the current available stock." };
  }

  const requestedQuantity = expectedQuantity + guestQuantity;
  const targetQuantity = Math.min(100, stockQuantity, requestedQuantity);
  if (targetQuantity <= expectedQuantity) {
    return { kind: "unavailable", reason: "There is no remaining stock available to merge this item." };
  }

  if (currentQuantity === expectedQuantity) {
    return {
      kind: "apply",
      targetQuantity,
      addedQuantity: targetQuantity - expectedQuantity,
      adjusted: targetQuantity < requestedQuantity,
    };
  }

  // Retrying the same merge request is safe: it is recognized by the base and
  // target quantities instead of incrementing the same guest quantity twice.
  if (currentQuantity === targetQuantity) {
    return { kind: "already-applied", targetQuantity };
  }

  return {
    kind: "conflict",
    reason: "The account cart changed on another device. Refresh the cart and retry this item.",
  };
}
