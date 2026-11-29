import { NextResponse } from "next/server";
import { releaseExpiredOrderReservations } from "@/lib/stock-reservation-expiry";
import { pruneExpiredGuestRateLimitBuckets } from "@/lib/guest-order-rate-limit";

export async function POST(request: Request) {
  const configuredSecret = process.env.CRON_SECRET;
  const authorization = request.headers.get("authorization");
  if (!configuredSecret || authorization !== `Bearer ${configuredSecret}`) return NextResponse.json({ error: "Unauthorized." }, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const reservations = await releaseExpiredOrderReservations();
    const prunedRateLimitBuckets = await pruneExpiredGuestRateLimitBuckets();
    return NextResponse.json({ ...reservations, prunedRateLimitBuckets }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Expired stock reservation cleanup failed", error);
    return NextResponse.json({ error: "Reservation cleanup could not be completed." }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
