export function hasExactlyOneCouponRedeemer(input: { customerId: string | null; guestSessionId: string | null }) {
  return (input.customerId !== null) !== (input.guestSessionId !== null);
}
