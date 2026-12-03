import { createHash } from "node:crypto";
import { isIP } from "node:net";

export type GuestRateLimitOperation = "guest-session" | "checkout" | "proof-redemption" | "proof-recovery" | "order-view" | "deletion-otp-request" | "deletion-otp-verify";
type Policy = { windowMs: number; ipLimit: number; orderLimit?: number; userLimit?: number };

export const GUEST_RATE_LIMIT_POLICIES: Record<GuestRateLimitOperation, Policy> = {
  "guest-session": { windowMs: 60 * 60_000, ipLimit: 20 },
  checkout: { windowMs: 60 * 60_000, ipLimit: 20 },
  "proof-redemption": { windowMs: 15 * 60_000, ipLimit: 20, orderLimit: 5 },
  "proof-recovery": { windowMs: 60 * 60_000, ipLimit: 10, orderLimit: 3 },
  "order-view": { windowMs: 60 * 60_000, ipLimit: 120, orderLimit: 60 },
  "deletion-otp-request": { windowMs: 60 * 60_000, ipLimit: 10, userLimit: 3 },
  "deletion-otp-verify": { windowMs: 15 * 60_000, ipLimit: 30, userLimit: 10 },
};

export type RateLimitIncrementer = (keyHash: string, windowMs: number, now: Date) => Promise<{ hitCount: number; expiresAt: Date }>;

export function guestRateLimitKeyHash(operation: GuestRateLimitOperation, dimension: "ip" | "order" | "user", value: string) {
  return createHash("sha256").update(`lunecraft:guest-rate-limit:v1:${operation}:${dimension}:${value}`).digest("hex");
}

export function getClientIpForRateLimit(request: Request, isProduction = process.env.NODE_ENV === "production") {
  // This must be overwritten by the trusted reverse proxy, not passed through from clients.
  const forwarded = request.headers.get("x-real-ip")?.trim() ?? "";
  if (forwarded && forwarded.length <= 64 && isIP(forwarded)) return forwarded;
  return isProduction ? null : "127.0.0.1";
}

export async function evaluateRateLimit(input: {
  operation: GuestRateLimitOperation;
  ip: string;
  orderNumber?: string;
  userId?: string;
  now?: Date;
  increment: RateLimitIncrementer;
}) {
  const policy = GUEST_RATE_LIMIT_POLICIES[input.operation];
  const now = input.now ?? new Date();
  const buckets: { dimension: "ip" | "order" | "user"; value: string; limit: number }[] = [
    { dimension: "ip", value: input.ip, limit: policy.ipLimit },
  ];
  if (input.orderNumber && policy.orderLimit) buckets.push({ dimension: "order", value: input.orderNumber.trim().toUpperCase(), limit: policy.orderLimit });
  if (input.userId && policy.userLimit) buckets.push({ dimension: "user", value: input.userId, limit: policy.userLimit });

  let retryAfterSeconds = 0;
  for (const bucket of buckets) {
    const state = await input.increment(guestRateLimitKeyHash(input.operation, bucket.dimension, bucket.value), policy.windowMs, now);
    if (state.hitCount > bucket.limit) retryAfterSeconds = Math.max(retryAfterSeconds, Math.ceil((state.expiresAt.getTime() - now.getTime()) / 1000));
  }
  return { allowed: retryAfterSeconds === 0, retryAfterSeconds };
}
