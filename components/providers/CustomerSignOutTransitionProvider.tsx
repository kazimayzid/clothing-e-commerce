"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LoaderCircle, LogOut } from "lucide-react";
import { toast } from "sonner";
import LoadingScreen from "@/components/shared/LoadingScreen";
import { authClient } from "@/lib/auth-client";
import { beginCustomerSignOut } from "@/lib/customer-signout-transition";

type CustomerSignOutContextValue = {
  startSignOut: () => void;
  isPending: boolean;
};

const CustomerSignOutContext = createContext<CustomerSignOutContextValue | null>(null);

export function useCustomerSignOut() {
  const context = useContext(CustomerSignOutContext);
  if (!context) throw new Error("useCustomerSignOut must be used inside CustomerSignOutTransitionProvider.");
  return context;
}

export default function CustomerSignOutTransitionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [phase, setPhase] = useState<"idle" | "pending" | "error">("idle");
  const [isPending, setIsPending] = useState(false);
  const [sessionStillActive, setSessionStillActive] = useState<boolean | null>(null);
  const requestLock = useRef(false);

  const startSignOut = useCallback(() => {
    if (requestLock.current) return;
    requestLock.current = true;

    const operation = beginCustomerSignOut({
      startRequest: () => authClient.signOut(),
      navigateHome: () => router.replace("/"),
      onPending: () => {
        setIsPending(true);
        setPhase("pending");
      },
    });

    void operation.then(async ({ error }) => {
      if (error) throw new Error("SIGN_OUT_FAILED");
      // The response confirms the server invalidated this session. A document
      // navigation then reconstructs the storefront with a fresh signed-out session.
      window.location.replace("/");
    }).catch(async () => {
      let sessionIsActive: boolean | null = null;
      try {
        // Bypass Better Auth's signed-cookie cache so the Home UI reconciles
        // against the actual server session after a network/error response.
        const sessionCheck = await authClient.getSession({ query: { disableCookieCache: true } });
        sessionIsActive = Boolean(sessionCheck.data?.session);
      } catch {
        // The account remains covered by the recovery screen until the user retries.
      }
      router.refresh();
      requestLock.current = false;
      setIsPending(false);
      setSessionStillActive(sessionIsActive);
      setPhase("error");
      toast.error("Sign-out could not be confirmed. Your session may still be active; retry to sign out.");
    });
  }, [router]);

  if (phase === "pending") return <LoadingScreen />;

  if (phase === "error" && pathname !== "/") {
    return <SignOutRecovery startSignOut={startSignOut} onGoHome={() => router.replace("/")} sessionStillActive={sessionStillActive} />;
  }

  return (
    <CustomerSignOutContext.Provider value={{ startSignOut, isPending }}>
      {children}
      {phase === "error" && <SignOutFailureNotice startSignOut={startSignOut} sessionStillActive={sessionStillActive} />}
    </CustomerSignOutContext.Provider>
  );
}

function SignOutRecovery({ startSignOut, onGoHome, sessionStillActive }: { startSignOut: () => void; onGoHome: () => void; sessionStillActive: boolean | null }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F5F4F0] p-5">
      <div role="alert" className="w-full max-w-md border border-rose-200 bg-white p-5 shadow-sm">
        <h1 className="font-serif text-lg text-stone-900">Sign-out could not be confirmed</h1>
        <p className="mt-2 text-xs leading-5 text-stone-600">{sessionStillActive === false ? "A fresh session check found no active session, but the sign-out response itself failed." : sessionStillActive === true ? "A fresh session check found that your session is still active." : "We could not refresh the session status, so it may still be active."} Retry sign-out or go to Home; the Account page will stay hidden until you leave this screen.</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={startSignOut} className="inline-flex min-h-10 items-center gap-2 bg-stone-900 px-4 text-xs font-medium text-white"><LogOut className="size-3.5" />Retry sign out</button>
          <button type="button" onClick={onGoHome} className="min-h-10 border border-stone-300 px-4 text-xs text-stone-700">Go to Home</button>
        </div>
      </div>
    </div>
  );
}

function SignOutFailureNotice({ startSignOut, sessionStillActive }: { startSignOut: () => void; sessionStillActive: boolean | null }) {
  return (
    <div role="alert" className="fixed inset-x-3 top-3 z-[120] mx-auto flex max-w-xl flex-col gap-3 border border-rose-200 bg-white p-4 shadow-lg sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-xs font-medium text-rose-800">Sign-out could not be confirmed</p>
        <p className="mt-1 text-[10px] leading-4 text-stone-600">{sessionStillActive === false ? "Session check found no active session, but the sign-out response failed." : sessionStillActive === true ? "Your session is still active." : "Session status could not be refreshed."} Retry to confirm sign-out.</p>
      </div>
      <button type="button" onClick={startSignOut} className="inline-flex min-h-9 shrink-0 items-center justify-center gap-2 bg-stone-900 px-3 text-[10px] font-medium text-white"><LoaderCircle className="size-3.5" />Retry sign out</button>
    </div>
  );
}
