"use client";

import { useRef, useState } from "react";
import { Check, LoaderCircle, MapPin, Pencil, Plus, Star, Trash2, X } from "lucide-react";
import AccountPageHeader from "@/components/account/AccountPageHeader";
import { toast } from "sonner";

type Address = { id: string; label: "HOME" | "OFFICE" | "OTHER"; fullName: string; phone: string; country: string; state: string | null; city: string; postalCode: string; addressLine1: string; addressLine2: string | null; isDefault: boolean; createdAt: string; updatedAt: string };
type AddressInput = Omit<Address, "id" | "isDefault" | "createdAt" | "updatedAt"> & { isDefault?: boolean };

export default function AddressBookClient({ addresses: initialAddresses }: { addresses: Address[] }) {
  const [addresses, setAddresses] = useState(initialAddresses);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAddress, setEditingAddress] = useState<Address | null>(null);
  const [pending, setPending] = useState<Set<string>>(new Set());
  const pendingRef = useRef(new Set<string>());

  async function runPending(key: string, operation: () => Promise<void>) {
    if (pendingRef.current.has(key)) return;
    pendingRef.current.add(key); setPending(new Set(pendingRef.current));
    try { await operation(); }
    finally { pendingRef.current.delete(key); setPending(new Set(pendingRef.current)); }
  }

  async function request(path: string, method: string, body?: unknown) {
    const response = await fetch(path, { method, credentials: "same-origin", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const result: unknown = await response.json().catch(() => null);
    if (!response.ok) throw new Error(typeof result === "object" && result && "error" in result && typeof result.error === "string" ? result.error : "Could not update saved addresses.");
    return result as { address?: Address; addresses?: Address[] };
  }
  async function saveAddress(input: AddressInput, id?: string) {
    await runPending("save", async () => {
      const result = await request(id ? `/api/v1/customer/addresses/${id}` : "/api/v1/customer/addresses", id ? "PATCH" : "POST", input);
      if (id && result.address) setAddresses((current) => current.map((address) => address.id === id ? result.address! : { ...address, isDefault: result.address!.isDefault ? false : address.isDefault }));
      else if (result.address) setAddresses((current) => [...current.map((address) => result.address!.isDefault ? { ...address, isDefault: false } : address), result.address!]);
      setDialogOpen(false);
      toast.success(id ? "Address updated." : "Address saved.");
    }).catch((error) => toast.error(error instanceof Error ? error.message : "Could not save this address."));
  }
  async function removeAddress(id: string) {
    await runPending(`delete:${id}`, async () => {
      await request(`/api/v1/customer/addresses/${id}`, "DELETE");
      setAddresses((current) => current.filter((address) => address.id !== id));
      toast.success("Address removed.");
    }).catch((error) => toast.error(error instanceof Error ? error.message : "Could not remove this address."));
  }
  async function setDefault(id: string) {
    await runPending(`default:${id}`, async () => {
      const result = await request(`/api/v1/customer/addresses/${id}/default`, "POST");
      if (!result.address) throw new Error("Address response was invalid.");
      setAddresses((current) => current.map((address) => ({ ...address, isDefault: address.id === id })));
      toast.success("Default address updated.");
    }).catch((error) => toast.error(error instanceof Error ? error.message : "Could not update the default address."));
  }
  const startCreate = () => { setEditingAddress(null); setDialogOpen(true); };
  return <>
    <AccountPageHeader title="Address Book" description="Keep the places you love to receive your LuneCraft pieces." aside={<button type="button" disabled={pending.has("save")} onClick={startCreate} className="inline-flex min-h-10 items-center justify-center gap-2 bg-stone-900 px-4 text-[10px] font-medium text-white transition hover:bg-stone-700 disabled:opacity-50"><Plus className="size-3.5" />Add address</button>} />
    {addresses.length ? <div className="grid gap-3 md:grid-cols-2">{addresses.map((address) => <article key={address.id} className={`border bg-white p-4 sm:p-5 ${address.isDefault ? "border-[#c9b27e]" : "border-stone-200"}`}><div className="flex items-start justify-between gap-3"><div className="flex items-center gap-2"><span className="flex size-8 items-center justify-center bg-[#f5f2ec] text-[#8e6b2f]"><MapPin className="size-4" /></span><div><p className="text-xs font-medium text-stone-900">{address.label[0] + address.label.slice(1).toLowerCase()}</p><p className="mt-0.5 text-[9px] text-stone-400">{address.isDefault ? "Default address" : "Saved address"}</p></div></div>{address.isDefault && <span className="inline-flex items-center gap-1 text-[9px] font-medium text-[#8e6b2f]"><Star className="size-3 fill-current" />DEFAULT</span>}</div><div className="mt-5 text-[11px] leading-5 text-stone-600"><p className="font-medium text-stone-800">{address.fullName}</p><p>{address.addressLine1}</p>{address.addressLine2 && <p>{address.addressLine2}</p>}<p>{[address.city, address.state, address.postalCode].filter(Boolean).join(", ")}</p><p>{address.country}</p><p className="mt-1 text-stone-500">{address.phone}</p></div><div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-stone-100 pt-3"><button type="button" disabled={pending.has("save")} onClick={() => { setEditingAddress(address); setDialogOpen(true); }} className="inline-flex min-h-8 items-center gap-1.5 text-[10px] text-stone-600 hover:text-stone-950 disabled:opacity-50"><Pencil className="size-3" />Edit</button>{!address.isDefault && <button type="button" disabled={pending.has(`default:${address.id}`)} aria-busy={pending.has(`default:${address.id}`)} onClick={() => void setDefault(address.id)} className="inline-flex min-h-8 items-center gap-1.5 text-[10px] text-stone-600 hover:text-stone-950 disabled:opacity-50">{pending.has(`default:${address.id}`) ? <LoaderCircle className="size-3 animate-spin" /> : <Check className="size-3" />}{pending.has(`default:${address.id}`) ? "Updating…" : "Set as default"}</button>}<button type="button" disabled={pending.has(`delete:${address.id}`)} aria-busy={pending.has(`delete:${address.id}`)} onClick={() => void removeAddress(address.id)} className="ml-auto inline-flex min-h-8 items-center gap-1.5 text-[10px] text-stone-500 hover:text-rose-700 disabled:opacity-50">{pending.has(`delete:${address.id}`) ? <LoaderCircle className="size-3 animate-spin" /> : <Trash2 className="size-3" />}{pending.has(`delete:${address.id}`) ? "Deleting…" : "Delete"}</button></div></article>)}</div> : <section className="flex min-h-56 flex-col items-center justify-center border border-dashed border-stone-300 bg-white px-6 text-center"><MapPin className="size-5 text-[#a88238]" /><h2 className="mt-4 font-serif text-xl text-stone-900">No saved addresses</h2><p className="mt-2 text-xs text-stone-500">Add an address to your customer account.</p><button type="button" onClick={startCreate} className="mt-4 min-h-10 bg-stone-900 px-4 text-xs text-white">Add your first address</button></section>}
    {dialogOpen && <AddressFormDialog initialAddress={editingAddress} busy={pending.has("save")} onClose={() => setDialogOpen(false)} onSave={saveAddress} />}
  </>;
}

function AddressFormDialog({ initialAddress, busy, onClose, onSave }: { initialAddress: Address | null; busy: boolean; onClose: () => void; onSave: (address: AddressInput, id?: string) => void }) {
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    onSave({ fullName: String(form.get("fullName") ?? ""), phone: String(form.get("phone") ?? ""), label: String(form.get("label") ?? "OTHER") as Address["label"], country: String(form.get("country") ?? ""), state: String(form.get("state") ?? "") || null, city: String(form.get("city") ?? ""), postalCode: String(form.get("postalCode") ?? ""), addressLine1: String(form.get("addressLine1") ?? ""), addressLine2: String(form.get("addressLine2") ?? "") || null }, initialAddress?.id);
  }
  const fieldClass = "mt-1 h-10 w-full border border-stone-200 bg-white px-3 text-xs text-stone-800 outline-none focus:border-stone-500";
  return <div className="fixed inset-0 z-[70] flex items-end justify-center bg-stone-950/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}><section role="dialog" aria-modal="true" aria-labelledby="address-dialog-title" className="max-h-[92dvh] w-full max-w-xl overflow-y-auto rounded-t-xl bg-white shadow-xl sm:rounded-lg"><header className="sticky top-0 flex items-start justify-between gap-4 border-b border-stone-200 bg-white px-5 py-4"><div><h2 id="address-dialog-title" className="font-serif text-xl text-stone-900">{initialAddress ? "Edit address" : "Add a new address"}</h2><p className="mt-1 text-[10px] text-stone-500">Saved privately to your account.</p></div><button type="button" onClick={onClose} disabled={busy} aria-label="Close address dialog" className="flex size-9 items-center justify-center text-stone-500 hover:bg-stone-100"><X className="size-4" /></button></header><form onSubmit={submit} className="grid gap-4 p-5 sm:grid-cols-2"><label className="text-[10px] text-stone-500">Full name<input required maxLength={200} name="fullName" defaultValue={initialAddress?.fullName ?? ""} className={fieldClass} /></label><label className="text-[10px] text-stone-500">Phone<input required maxLength={40} name="phone" defaultValue={initialAddress?.phone ?? ""} className={fieldClass} /></label><label className="text-[10px] text-stone-500">Address type<select name="label" defaultValue={initialAddress?.label ?? "OTHER"} className={fieldClass}><option value="HOME">Home</option><option value="OFFICE">Office</option><option value="OTHER">Other</option></select></label><label className="text-[10px] text-stone-500">Country<input required maxLength={100} name="country" defaultValue={initialAddress?.country ?? ""} className={fieldClass} /></label><label className="text-[10px] text-stone-500">Address line 1<input required maxLength={250} name="addressLine1" defaultValue={initialAddress?.addressLine1 ?? ""} className={fieldClass} /></label><label className="text-[10px] text-stone-500">Address line 2<input maxLength={250} name="addressLine2" defaultValue={initialAddress?.addressLine2 ?? ""} className={fieldClass} /></label><label className="text-[10px] text-stone-500">City<input required maxLength={100} name="city" defaultValue={initialAddress?.city ?? ""} className={fieldClass} /></label><label className="text-[10px] text-stone-500">State / region<input maxLength={100} name="state" defaultValue={initialAddress?.state ?? ""} className={fieldClass} /></label><label className="text-[10px] text-stone-500">Postal code<input required maxLength={30} name="postalCode" defaultValue={initialAddress?.postalCode ?? ""} className={fieldClass} /></label><div className="flex justify-end gap-2 border-t border-stone-100 pt-4 sm:col-span-2"><button type="button" disabled={busy} onClick={onClose} className="min-h-10 border border-stone-200 px-4 text-xs text-stone-600">Cancel</button><button disabled={busy} aria-busy={busy} type="submit" className="inline-flex min-h-10 min-w-32 items-center justify-center gap-2 bg-stone-900 px-4 text-xs font-medium text-white disabled:opacity-60">{busy && <LoaderCircle className="size-3.5 animate-spin" />}{busy ? "Saving…" : "Save address"}</button></div></form></section></div>;
}
