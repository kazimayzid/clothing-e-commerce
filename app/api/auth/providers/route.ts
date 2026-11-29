import { NextResponse } from "next/server";
import { getGoogleOAuthConfig } from "@/lib/google-oauth-config";

export function GET() {
  return NextResponse.json(
    { google: Boolean(getGoogleOAuthConfig(process.env)) },
    { headers: { "Cache-Control": "public, max-age=60, stale-while-revalidate=300" } },
  );
}
