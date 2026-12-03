"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, KeyRound, LoaderCircle, LogOut, ShieldCheck, Trash2, X } from "lucide-react";
import { useCustomerSignOut } from "@/components/providers/CustomerSignOutTransitionProvider";
import AccountPageHeader from "@/components/account/AccountPageHeader";
import { formatCustomerDate } from "@/lib/customer-format";
import LinkGoogleAccountButton from "@/components/account/LinkGoogleAccountButton";
import { toast } from "sonner";

type Profile = { id: string; name: string; email: string; emailVerified: boolean; createdAt: string; phone: string; providers: string[] };

export default function ProfileSettingsClient({ profile, deletionReauth = null }: { profile: Profile; deletionReauth?: "failed" | null }) {
  const router = useRouter();
  const { startSignOut, isPending: signingOut } = useCustomerSignOut();
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [busy, setBusy] = useState(false);
  const [deletionOpen, setDeletionOpen] = useState(deletionReauth !== null);
  const [deletionText, setDeletionText] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [emailOtpVerified, setEmailOtpVerified] = useState(false);
  const [otpRequested, setOtpRequested] = useState(false);
  const [maskedOtpEmail, setMaskedOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpExpiresAt, setOtpExpiresAt] = useState(0);
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [clockNow, setClockNow] = useState(() => Date.now());
  const [requestingOtp, setRequestingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const actionLock = useRef(false);
  const [notice, setNotice] = useState("");
  const fieldClass = "mt-1.5 h-11 w-full border border-stone-200 bg-white px-3 text-xs text-stone-800 outline-none transition focus:border-stone-500";
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");
  const hasCredentialLogin = profile.providers.includes("credential");
  const hasGoogleLogin = profile.providers.includes("google");
  const resendSeconds = Math.max(0, Math.ceil((resendAvailableAt - clockNow) / 1000));
  const otpSecondsRemaining = Math.max(0, Math.ceil((otpExpiresAt - clockNow) / 1000));

  useEffect(() => {
    if (!resendAvailableAt && !otpExpiresAt) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [otpExpiresAt, resendAvailableAt]);

  useEffect(() => {
    if (!deletionReauth) return;
    toast.error("The verification request could not be confirmed. Request a new email code to continue.");
    window.history.replaceState({}, "", "/account/profile");
  }, [deletionReauth]);

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (actionLock.current) return; actionLock.current = true; setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/v1/customer/profile", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, phone: phone || null }) });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Could not save your profile.");
      setNotice("Your profile has been saved.");
      router.refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save your profile."); }
    finally { actionLock.current = false; setBusy(false); }
  }

  async function deleteAccount() {
    if (deletionText !== "DELETE" || actionLock.current) return;
    if (hasCredentialLogin && !reauthPassword) return;
    if (!hasCredentialLogin && (!hasGoogleLogin || !emailOtpVerified)) return;
    actionLock.current = true; setDeleting(true);
    try {
      if (hasCredentialLogin) {
        const verification = await fetch("/api/v1/customer/account/reauth/email", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: reauthPassword }),
        });
        const verificationBody: unknown = await verification.json().catch(() => null);
        if (!verification.ok) {
          const message = typeof verificationBody === "object" && verificationBody && "error" in verificationBody && typeof verificationBody.error === "string" ? verificationBody.error : "Password verification failed. Please try again.";
          throw new Error(message);
        }
        setReauthPassword("");
      }
      const response = await fetch("/api/v1/customer/account", { method: "DELETE", credentials: "same-origin", cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message = typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Could not delete your account. Please try again.";
        throw new Error(message);
      }
      window.location.replace("/account-deleted");
    } catch (error) {
      setEmailOtpVerified(false);
      toast.error(error instanceof Error ? error.message : "Could not delete your account. Please try again.");
    } finally { setReauthPassword(""); actionLock.current = false; setDeleting(false); }
  }

  function applyOtpCooldown(seconds: unknown) {
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return;
    setClockNow(Date.now());
    setResendAvailableAt(Date.now() + Math.ceil(seconds) * 1000);
  }

  async function requestDeletionOtp() {
    if (actionLock.current || requestingOtp || !hasGoogleLogin || hasCredentialLogin) return;
    actionLock.current = true; setRequestingOtp(true);
    try {
      const response = await fetch("/api/v1/customer/account/reauth/email-otp/request", { method: "POST", credentials: "same-origin", cache: "no-store" });
      const body: unknown = await response.json().catch(() => null);
      if (typeof body === "object" && body && "retryAfterSeconds" in body) applyOtpCooldown(body.retryAfterSeconds);
      if (!response.ok || typeof body !== "object" || !body || !("maskedEmail" in body) || typeof body.maskedEmail !== "string" || !("expiresInSeconds" in body) || typeof body.expiresInSeconds !== "number") {
        const message = typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Could not send the email verification code.";
        throw new Error(message);
      }
      setMaskedOtpEmail(body.maskedEmail);
      setOtpRequested(true);
      setOtpCode("");
      setOtpExpiresAt(Date.now() + body.expiresInSeconds * 1000);
      applyOtpCooldown("retryAfterSeconds" in body ? body.retryAfterSeconds : 60);
      setEmailOtpVerified(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send the verification code.");
    } finally {
      actionLock.current = false;
      setRequestingOtp(false);
    }
  }

  async function verifyDeletionOtp() {
    if (actionLock.current || verifyingOtp || !/^\d{6}$/.test(otpCode) || otpSecondsRemaining === 0) return;
    actionLock.current = true; setVerifyingOtp(true);
    try {
      const response = await fetch("/api/v1/customer/account/reauth/email-otp/verify", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: otpCode }),
      });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok || typeof body !== "object" || !body || !("verified" in body) || body.verified !== true) {
        const message = typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "The verification code could not be verified.";
        throw new Error(message);
      }
      setEmailOtpVerified(true);
      setOtpCode("");
      toast.success("Email verification complete. Continue with the final deletion confirmation.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The verification code could not be verified.");
    } finally {
      actionLock.current = false;
      setVerifyingOtp(false);
    }
  }

  return <>
    <AccountPageHeader title="Profile Settings" description="Manage the personal details connected to your customer account." />
    {notice && <p role="status" className="mb-5 border border-stone-200 bg-white px-4 py-3 text-xs leading-5 text-stone-600">{notice}</p>}
    <form onSubmit={saveProfile} className="space-y-5">
      <section className="border border-stone-200 bg-white p-4 sm:p-6">
        <div className="border-b border-stone-100 pb-4"><p className="text-[9px] tracking-[0.17em] text-[#9b7a3b]">PERSONAL INFORMATION</p><h2 className="mt-1 font-serif text-lg text-stone-900">Your details</h2></div>
        <div className="flex items-center gap-4 py-5"><span className="flex size-16 items-center justify-center rounded-full bg-[#eee9df] font-serif text-lg text-stone-800">{initials}</span><p className="text-xs text-stone-500">Customer profile</p></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-[10px] text-stone-500">Full name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} className={fieldClass} autoComplete="name" /></label>
          <label className="text-[10px] text-stone-500">Email address<input type="email" value={profile.email} readOnly className={`${fieldClass} bg-stone-50`} autoComplete="email" /><span className={`mt-2 inline-flex items-center gap-1 text-[9px] ${profile.emailVerified ? "text-emerald-700" : "text-amber-700"}`}>{profile.emailVerified ? <BadgeCheck className="size-3" /> : null}{profile.emailVerified ? "Email verified" : "Email not verified"}</span></label>
          <label className="text-[10px] text-stone-500 sm:col-span-2">Phone number<input type="tel" maxLength={40} value={phone} onChange={(event) => setPhone(event.target.value)} className={fieldClass} autoComplete="tel" /></label>
        </div>
        <div className="mt-5 flex justify-end border-t border-stone-100 pt-4"><button disabled={busy} aria-busy={busy} type="submit" className="inline-flex min-h-10 min-w-32 items-center justify-center gap-2 bg-stone-900 px-5 text-xs font-medium text-white transition hover:bg-stone-700 disabled:opacity-50">{busy && <LoaderCircle className="size-3.5 animate-spin" />}{busy ? "Saving…" : "Save changes"}</button></div>
      </section>
    </form>
    <section className="mt-5 border border-stone-200 bg-white p-4 sm:p-6"><div className="border-b border-stone-100 pb-4"><p className="text-[9px] tracking-[0.17em] text-[#9b7a3b]">ACCOUNT INFORMATION</p><h2 className="mt-1 font-serif text-lg text-stone-900">Account details</h2></div><div className="grid gap-4 pt-4 sm:grid-cols-2"><div><p className="text-[9px] uppercase tracking-[0.12em] text-stone-400">Member since</p><p className="mt-1 text-xs text-stone-700">{formatCustomerDate(profile.createdAt)}</p></div><div><p className="text-[9px] uppercase tracking-[0.12em] text-stone-400">Email status</p><p className="mt-1 inline-flex items-center gap-1.5 text-xs text-stone-700"><ShieldCheck className="size-3.5" />{profile.emailVerified ? "Verified" : "Not verified"}</p></div></div></section>
    <section className="mt-5 border border-stone-200 bg-white p-4 sm:p-6"><div className="border-b border-stone-100 pb-4"><p className="text-[9px] tracking-[0.17em] text-[#9b7a3b]">SECURITY</p><h2 className="mt-1 font-serif text-lg text-stone-900">Sign-in &amp; security</h2></div><div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"><div className="flex items-start gap-3"><KeyRound className="mt-0.5 size-4 text-stone-400" /><div><p className="text-xs font-medium text-stone-800">Sign-in methods</p><p className="mt-1 text-[10px] text-stone-500">{profile.providers.includes("credential") ? "Email and password" : "No password credential"}{profile.providers.includes("google") ? " · Google" : ""}</p></div></div></div><div className="flex flex-col justify-between gap-3 border-t border-stone-100 py-4 sm:flex-row sm:items-center"><div><p className="text-xs font-medium text-stone-800">Google sign-in</p><p className="mt-1 text-[10px] text-stone-400">Link Google only while signed in to this verified account.</p></div><LinkGoogleAccountButton /></div><div className="flex flex-col justify-between gap-3 border-t border-stone-100 py-4 sm:flex-row sm:items-center"><div className="flex items-start gap-3"><LogOut className="mt-0.5 size-4 text-stone-400" /><div><p className="text-xs font-medium text-stone-800">Sign out</p><p className="mt-1 text-[10px] text-stone-400">End this customer session on this device.</p></div></div><button type="button" disabled={busy || signingOut} aria-busy={signingOut} onClick={startSignOut} className="inline-flex min-h-9 min-w-28 items-center justify-center gap-2 border border-stone-200 px-3 text-[10px] text-stone-600 hover:border-stone-400 disabled:cursor-wait disabled:opacity-60">{signingOut && <LoaderCircle className="size-3.5 animate-spin" />}{signingOut ? "Signing out…" : "Sign out"}</button></div></section>

    <section className="mt-5 border border-rose-200 bg-white p-4 sm:p-6"><p className="text-[9px] tracking-[0.17em] text-rose-700">PERMANENT ACCOUNT ACTION</p><h2 className="mt-1 font-serif text-lg text-stone-900">Delete account</h2><p className="mt-2 max-w-2xl text-xs leading-5 text-stone-600">You can permanently delete account access and personal profile data. Historical orders, item/price snapshots, order contact and shipping details, coupon usage, and necessary audit records will remain available to administer past purchases.</p><button type="button" onClick={() => { setDeletionText(""); setReauthPassword(""); setEmailOtpVerified(false); setOtpCode(""); setOtpRequested(false); setDeletionOpen(true); }} className="mt-4 inline-flex min-h-10 items-center gap-2 border border-rose-300 px-4 text-xs font-medium text-rose-700 hover:bg-rose-50"><Trash2 className="size-3.5" />Delete Account Permanently</button></section>

    {deletionOpen && <div className="fixed inset-0 z-[90] flex items-end justify-center bg-stone-950/55 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !deleting && !requestingOtp && !verifyingOtp) setDeletionOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="delete-account-title" className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-xl bg-white p-5 shadow-2xl sm:rounded-lg sm:p-6"><div className="flex items-start justify-between gap-4"><div><h2 id="delete-account-title" className="font-serif text-xl text-stone-900">Delete your account permanently?</h2><p className="mt-2 text-xs leading-5 text-stone-600">This cannot be undone. Your sign-in methods, active sessions, name, profile image, phone, saved addresses, cart, wishlist, merge receipts and customer notes will be removed. Your customer record will be anonymized.</p></div><button type="button" disabled={deleting || requestingOtp || verifyingOtp} onClick={() => setDeletionOpen(false)} aria-label="Close delete account dialog" className="flex size-9 shrink-0 items-center justify-center text-stone-500 hover:bg-stone-100 disabled:opacity-50"><X className="size-4" /></button></div><p className="mt-4 border-l-2 border-amber-400 bg-amber-50 p-3 text-xs leading-5 text-amber-900">Orders, order items and their historical totals, customer/order grouping, coupon redemption/usage records, and existing Admin audit history are retained. Order contact and shipping snapshots are also retained for purchase administration.</p><p className="mt-2 text-[10px] leading-5 text-stone-500">Earlier Admin audit snapshots may also retain information recorded when those actions occurred. Retention duration is governed by the store’s separate business-record retention policy.</p>
      {hasCredentialLogin ? <label className="mt-4 block text-xs text-stone-600">Current password<input type="password" autoComplete="current-password" required value={reauthPassword} onChange={(event) => setReauthPassword(event.target.value)} className="mt-1.5 h-11 w-full border border-stone-200 px-3 text-sm outline-none focus:border-stone-500" /></label> : hasGoogleLogin ? <div className="mt-4 border border-stone-200 p-3"><p className="text-xs font-medium text-stone-800">Verify your email address</p><p className="mt-1 text-[10px] leading-4 text-stone-500">Email OTP verifies control of your verified address. It does not revoke the Google authorization grant.</p><p className="mt-2 text-[10px] text-stone-600">{otpRequested ? <>Code sent to <strong>{maskedOtpEmail}</strong>.</> : "A six-digit code will be sent to your verified email address."}</p><button type="button" disabled={deleting || requestingOtp || verifyingOtp || resendSeconds > 0 || emailOtpVerified} aria-busy={requestingOtp} onClick={() => void requestDeletionOtp()} className="mt-3 inline-flex min-h-9 items-center gap-2 border border-stone-300 px-3 text-xs disabled:opacity-50">{requestingOtp && <LoaderCircle className="size-3.5 animate-spin" />}{requestingOtp ? "Sending code…" : otpRequested ? resendSeconds > 0 ? `Resend in ${resendSeconds}s` : "Resend code" : "Send verification code"}</button>{otpRequested && !emailOtpVerified && <><p className="mt-2 text-[10px] text-stone-500">Code expires in {Math.floor(otpSecondsRemaining / 60)}:{String(otpSecondsRemaining % 60).padStart(2, "0")}.</p><label htmlFor="account-deletion-email-otp" className="mt-3 block text-[10px] text-stone-600">Six-digit verification code<input id="account-deletion-email-otp" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otpCode} onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 6))} className="mt-1.5 h-11 w-full border border-stone-200 px-3 font-mono text-lg tracking-[0.35em] outline-none focus:border-stone-500" /></label><button type="button" disabled={deleting || verifyingOtp || otpCode.length !== 6 || otpSecondsRemaining === 0} aria-busy={verifyingOtp} onClick={() => void verifyDeletionOtp()} className="mt-3 inline-flex min-h-9 items-center gap-2 bg-stone-900 px-3 text-xs text-white disabled:opacity-50">{verifyingOtp && <LoaderCircle className="size-3.5 animate-spin" />}{verifyingOtp ? "Verifying…" : "Verify code"}</button></>}{emailOtpVerified && <p role="status" className="mt-3 border border-emerald-200 bg-emerald-50 p-2 text-[10px] text-emerald-800">Email verification complete. You can continue with the final deletion confirmation.</p>}</div> : <p className="mt-4 text-xs text-rose-700">No supported sign-in method is linked for fresh reauthentication. Contact support.</p>}
      {hasGoogleLogin && <p className="mt-3 text-[10px] leading-5 text-stone-500">Email verification confirms access to your verified email; it does not revoke Google’s authorization grant. Deleting your account removes the Google tokens LuneCraft stores locally. You may also remove LuneCraft from <a className="underline underline-offset-2" href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">your Google Account connected apps</a>.</p>}
      <label className="mt-4 block text-xs text-stone-600">Type <strong>DELETE</strong> to confirm<input autoComplete="off" value={deletionText} onChange={(event) => setDeletionText(event.target.value)} className="mt-1.5 h-11 w-full border border-stone-200 px-3 font-mono text-sm outline-none focus:border-stone-500" /></label><div className="mt-5 flex justify-end gap-2 border-t border-stone-100 pt-4"><button type="button" disabled={deleting || requestingOtp || verifyingOtp} onClick={() => setDeletionOpen(false)} className="min-h-10 border border-stone-200 px-4 text-xs text-stone-600">Cancel</button><button type="button" disabled={deleting || requestingOtp || verifyingOtp || deletionText !== "DELETE" || (hasCredentialLogin ? !reauthPassword : !emailOtpVerified)} aria-busy={deleting} onClick={() => void deleteAccount()} className="inline-flex min-h-10 min-w-48 items-center justify-center gap-2 bg-rose-700 px-4 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">{deleting && <LoaderCircle className="size-3.5 animate-spin" />}{deleting ? "Verifying and deleting…" : "Delete Account Permanently"}</button></div></section></div>}
  </>;
}
