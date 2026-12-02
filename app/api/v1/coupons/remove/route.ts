import { NextResponse } from "next/server";

export async function DELETE() {
  return NextResponse.json({ removed: true }, { headers: { "Cache-Control": "private, no-store" } });
}
