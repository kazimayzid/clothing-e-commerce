"use client";

import { useState } from "react";
import { Link2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";

export default function LinkGoogleAccountButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function linkGoogle() {
    setBusy(true); setMessage("");
    try {
      const result = await authClient.linkSocial({ provider: "google", callbackURL: "/account/profile" });
      if (result.error) setMessage(result.error.message ?? "Google account linking could not be started.");
      else if (result.data?.url) window.location.assign(result.data.url);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Google account linking could not be started."); }
    finally { setBusy(false); }
  }
  return <div><button type="button" disabled={busy} onClick={() => void linkGoogle()} className="inline-flex min-h-9 items-center gap-2 border border-stone-200 px-3 text-[10px] text-stone-700 hover:border-stone-400 disabled:opacity-50"><Link2 className="size-3.5" />{busy ? "Connecting…" : "Link Google account"}</button>{message && <p role="alert" className="mt-2 text-[10px] text-rose-700">{message}</p>}</div>;
}
