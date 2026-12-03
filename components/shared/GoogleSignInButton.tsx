"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { acquireOAuthRequest, getCustomerOAuthErrorMessage, getGoogleAuthorizationUrl } from "@/lib/google-oauth-flow";

export default function GoogleSignInButton({ callbackURL, errorCallbackURL, mode, onError }: { callbackURL: string; errorCallbackURL: string; mode: "sign-in" | "sign-up"; onError: (message: string) => void }) {
  const [configured, setConfigured] = useState(false);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const requestLock = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const callbackError = getCustomerOAuthErrorMessage(params.get("oauthError") ?? params.get("error"));
    if (callbackError) onError(callbackError);

    let active = true;
    void fetch("/api/auth/providers", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Provider settings unavailable");
        return response.json() as Promise<{ google?: boolean }>;
      })
      .then((result) => { if (active) setConfigured(result.google === true); })
      .catch(() => { if (active) setConfigured(false); })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
  }, [onError]);

  async function signInWithGoogle() {
    if (!configured || !acquireOAuthRequest(requestLock)) return;
    setBusy(true);
    onError("");
    try {
      const intentResponse = await fetch("/api/auth/google-signup-intent", {
        method: mode === "sign-up" ? "POST" : "DELETE",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!intentResponse.ok) {
        const payload = await intentResponse.json().catch(() => null) as { error?: string } | null;
        throw new Error(payload?.error || "Google registration could not be prepared. Please try again.");
      }

      const result = await authClient.signIn.social({
        provider: "google",
        callbackURL,
        newUserCallbackURL: callbackURL,
        errorCallbackURL,
        ...(mode === "sign-up" ? { requestSignUp: true } : {}),
      });
      if (result.error) {
        if (mode === "sign-up") void fetch("/api/auth/google-signup-intent", { method: "DELETE", credentials: "same-origin", cache: "no-store" });
        onError(getCustomerOAuthErrorMessage(result.error.code) ?? "Google sign-in could not be started. Please try again.");
        return;
      }
      const authorizationUrl = getGoogleAuthorizationUrl(result.data?.url);
      if (!authorizationUrl) {
        if (mode === "sign-up") void fetch("/api/auth/google-signup-intent", { method: "DELETE", credentials: "same-origin", cache: "no-store" });
        onError("Google sign-in could not be started. Please try again or use email and password.");
        return;
      }
      window.location.assign(authorizationUrl);
    } catch (error) {
      if (mode === "sign-up") void fetch("/api/auth/google-signup-intent", { method: "DELETE", credentials: "same-origin", cache: "no-store" });
      onError(error instanceof Error ? error.message : "Google sign-in could not be started. Please try again.");
    } finally {
      requestLock.current = false;
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      onClick={() => void signInWithGoogle()}
      disabled={!configured || checking || busy}
      aria-busy={checking || busy}
      title={configured ? "Continue with Google" : "Google sign-in is not configured yet."}
      className="flex min-h-11 w-full items-center justify-center gap-2 rounded border border-neutral-300 bg-white px-4 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-50 disabled:cursor-not-allowed disabled:opacity-55"
    >
      {busy || checking ? <Loader2 className="size-4 animate-spin" /> : <span aria-hidden="true" className="font-bold text-base">G</span>}
      {checking ? "Checking Google sign-in…" : configured ? "Continue with Google" : "Google sign-in not configured"}
    </button>
  );
}
