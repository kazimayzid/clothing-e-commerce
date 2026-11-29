"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, KeyRound, LogOut, ShieldCheck } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import AccountPageHeader from "@/components/account/AccountPageHeader";
import { formatCustomerDate } from "@/lib/customer-format";
import LinkGoogleAccountButton from "@/components/account/LinkGoogleAccountButton";

type Profile = { id: string; name: string; email: string; emailVerified: boolean; createdAt: string; phone: string };

export default function ProfileSettingsClient({ profile }: { profile: Profile }) {
  const router = useRouter();
  const [name, setName] = useState(profile.name);
  const [phone, setPhone] = useState(profile.phone);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const fieldClass = "mt-1.5 h-11 w-full border border-stone-200 bg-white px-3 text-xs text-stone-800 outline-none transition focus:border-stone-500";
  const initials = name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("");

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setNotice("");
    try {
      const response = await fetch("/api/v1/customer/profile", { method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, phone: phone || null }) });
      const body: unknown = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body === "object" && body && "error" in body && typeof body.error === "string" ? body.error : "Could not save your profile.");
      setNotice("Your profile has been saved.");
    } catch (error) { setNotice(error instanceof Error ? error.message : "Could not save your profile."); }
    finally { setBusy(false); }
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
        <div className="mt-5 flex justify-end border-t border-stone-100 pt-4"><button disabled={busy} type="submit" className="min-h-10 bg-stone-900 px-5 text-xs font-medium text-white transition hover:bg-stone-700 disabled:opacity-50">{busy ? "Saving…" : "Save changes"}</button></div>
      </section>
    </form>
    <section className="mt-5 border border-stone-200 bg-white p-4 sm:p-6"><div className="border-b border-stone-100 pb-4"><p className="text-[9px] tracking-[0.17em] text-[#9b7a3b]">ACCOUNT INFORMATION</p><h2 className="mt-1 font-serif text-lg text-stone-900">Account details</h2></div><div className="grid gap-4 pt-4 sm:grid-cols-2"><div><p className="text-[9px] uppercase tracking-[0.12em] text-stone-400">Member since</p><p className="mt-1 text-xs text-stone-700">{formatCustomerDate(profile.createdAt)}</p></div><div><p className="text-[9px] uppercase tracking-[0.12em] text-stone-400">Email status</p><p className="mt-1 inline-flex items-center gap-1.5 text-xs text-stone-700"><ShieldCheck className="size-3.5" />{profile.emailVerified ? "Verified" : "Not verified"}</p></div></div></section>
    <section className="mt-5 border border-stone-200 bg-white p-4 sm:p-6"><div className="border-b border-stone-100 pb-4"><p className="text-[9px] tracking-[0.17em] text-[#9b7a3b]">SECURITY</p><h2 className="mt-1 font-serif text-lg text-stone-900">Sign-in &amp; security</h2></div><div className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center"><div className="flex items-start gap-3"><KeyRound className="mt-0.5 size-4 text-stone-400" /><div><p className="text-xs font-medium text-stone-800">Password</p><p className="mt-1 text-[10px] text-stone-400">Use the password controls on the sign-in page to manage credentials.</p></div></div></div><div className="flex flex-col justify-between gap-3 border-t border-stone-100 py-4 sm:flex-row sm:items-center"><div><p className="text-xs font-medium text-stone-800">Google sign-in</p><p className="mt-1 text-[10px] text-stone-400">Link Google only while signed in to this verified account.</p></div><LinkGoogleAccountButton /></div><div className="flex flex-col justify-between gap-3 border-t border-stone-100 py-4 sm:flex-row sm:items-center"><div className="flex items-start gap-3"><LogOut className="mt-0.5 size-4 text-stone-400" /><div><p className="text-xs font-medium text-stone-800">Sign out</p><p className="mt-1 text-[10px] text-stone-400">End this customer session on this device.</p></div></div><button type="button" onClick={() => void authClient.signOut().then(() => router.replace("/"))} className="min-h-9 border border-stone-200 px-3 text-[10px] text-stone-600 hover:border-stone-400">Sign out</button></div></section>
  </>;
}
