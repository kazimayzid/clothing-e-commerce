"use client";

import { useRef, useState } from "react";
import { Link2, LoaderCircle } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { getGoogleAuthorizationUrl } from "@/lib/google-oauth-flow";

export default function LinkGoogleAccountButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  async function linkGoogle() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage("");
    try {
      const result = await authClient.linkSocial({ provider: "google", callbackURL: "/account/profile" });
      if (result.error) throw new Error("Google account linking could not be started. Check that Google sign-in is configured and try again.");
      const url = getGoogleAuthorizationUrl(result.data?.url);
      if (!url) throw new Error("Google account linking could not be started. Please try again.");
      window.location.assign(url);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Google account linking could not be started."); lock.current = false; setBusy(false); }
  }
  return <div><button type="button" disabled={busy} aria-busy={busy} onClick={() => void linkGoogle()} className="inline-flex min-h-9 min-w-36 items-center justify-center gap-2 border border-stone-200 px-3 text-[10px] text-stone-700 hover:border-stone-400 disabled:opacity-50">{busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Link2 className="size-3.5" />}{busy ? "Connecting Google…" : "Link Google account"}</button>{message && <p role="alert" className="mt-2 text-[10px] text-rose-700">{message}</p>}</div>;
}
