import "server-only";

import { prisma } from "@/lib/prisma";
import { evaluateRateLimit, getClientIpForRateLimit, type GuestRateLimitOperation } from "@/lib/guest-order-rate-limit-policy";

async function incrementDatabaseBucket(keyHash: string, windowMs: number, now: Date) {
  const expiresAt = new Date(now.getTime() + windowMs);
  const rows = await prisma.$queryRaw<{ hit_count: number; window_expires_at: Date }[]>`
    INSERT INTO "guest_order_rate_limit_buckets" ("key_hash", "hit_count", "window_expires_at", "updated_at")
    VALUES (${keyHash}, 1, ${expiresAt}, ${now})
    ON CONFLICT ("key_hash") DO UPDATE SET
      "hit_count" = CASE
        WHEN "guest_order_rate_limit_buckets"."window_expires_at" <= EXCLUDED."updated_at" THEN 1
        ELSE "guest_order_rate_limit_buckets"."hit_count" + 1
      END,
      "window_expires_at" = CASE
        WHEN "guest_order_rate_limit_buckets"."window_expires_at" <= EXCLUDED."updated_at" THEN EXCLUDED."window_expires_at"
        ELSE "guest_order_rate_limit_buckets"."window_expires_at"
      END,
      "updated_at" = EXCLUDED."updated_at"
    RETURNING "hit_count", "window_expires_at"
  `;
  return { hitCount: rows[0].hit_count, expiresAt: rows[0].window_expires_at };
}

export async function enforceGuestOrderRateLimit(request: Request, operation: GuestRateLimitOperation, orderNumber?: string, userId?: string) {
  const ip = getClientIpForRateLimit(request);
  if (!ip) return { allowed: false, unavailable: true, retryAfterSeconds: 0 } as const;
  try {
    const result = await evaluateRateLimit({ operation, ip, orderNumber, userId, increment: incrementDatabaseBucket });
    return { ...result, unavailable: false } as const;
  } catch {
    console.error("Guest order rate-limit storage is unavailable.");
    return { allowed: false, unavailable: true, retryAfterSeconds: 0 } as const;
  }
}

export async function pruneExpiredGuestRateLimitBuckets(limit = 500, now = new Date()) {
  const safeLimit = Math.max(1, Math.min(1000, Math.floor(limit)));
  return prisma.$executeRaw`
    WITH expired AS (
      SELECT "key_hash" FROM "guest_order_rate_limit_buckets"
      WHERE "window_expires_at" <= ${now}
      ORDER BY "window_expires_at" ASC
      LIMIT ${safeLimit}
    )
    DELETE FROM "guest_order_rate_limit_buckets" AS buckets
    USING expired
    WHERE buckets."key_hash" = expired."key_hash"
  `;
}
