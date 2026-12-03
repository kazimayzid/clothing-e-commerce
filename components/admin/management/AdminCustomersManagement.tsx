"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Search, RefreshCw, ChevronLeft, ChevronRight, UserRound, MapPin, StickyNote, Activity, UsersRound, UserCheck, UserX, UserPlus } from "lucide-react";
import AdminDialog from "@/components/admin/management/AdminDialog";
import ManagementStatCard from "@/components/admin/management/ManagementStatCard";

type CustomerStatus = "ACTIVE" | "BLOCKED" | "DELETED";
type CustomerRow = { id: string; name: string; email: string; emailVerified: boolean; createdAt: string; phone: string | null; status: CustomerStatus };
type CustomerAddress = { id: string; label: "HOME" | "OFFICE" | "OTHER"; fullName: string; phone: string; country: string; state: string | null; city: string; postalCode: string; addressLine1: string; addressLine2: string | null; isDefault: boolean };
type CustomerNote = { id: string; content: string; createdAt: string; updatedAt: string; createdBy: { id: string; name: string } };
type CustomerActivity = { id: string; action: string; description: string; createdAt: string; actorName: string | null };
type CustomerOrderItem = { id: string; productTitle: string; productSlug: string; productImageUrl: string | null; sku: string | null; variantName: string; quantity: number; unitPrice: number; lineTotal: number };
type CustomerOrder = { id: string; orderNumber: string; status: string; paymentStatus: string; total: number; currency: string; createdAt: string; itemCount: number; contactName: string; contactEmail: string; contactPhone: string; shippingName: string; shippingPhone: string; shippingCountry: string; shippingState: string | null; shippingCity: string; shippingPostalCode: string; shippingAddressLine1: string; shippingAddressLine2: string | null; items: CustomerOrderItem[] };
type CustomerDetail = CustomerRow & { blockedAt: string | null; blockReason: string | null; deletedAt: string | null; addresses: CustomerAddress[]; orders: CustomerOrder[]; ordersVisible: boolean; activity: CustomerActivity[] };
type Stats = { total: number; active: number; blocked: number; deleted: number; newLast30Days: number };
type GuestOrderRow = { id: string; orderNumber: string; contactName: string; contactEmail: string; contactPhone: string; createdAt: string; status: string; total: number; currency: string; lineCount: number; possibleEmailMatchOrders: number; possiblePhoneMatchOrders: number };
type Confirmation = { customer: CustomerDetail; action: "BLOCK" | "UNBLOCK" } | null;

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as ({ error?: string } & T) | null;
  if (!response.ok) throw new Error(body?.error ?? `Request failed (${response.status}).`);
  if (!body) throw new Error("The server returned an empty response.");
  return body;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));
}

export default function AdminCustomersManagement({ canReadOrders, canUpdate, canBlock, canManageNotes }: { canReadOrders: boolean; canUpdate: boolean; canBlock: boolean; canManageNotes: boolean }) {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [stats, setStats] = useState<Stats>({ total: 0, active: 0, blocked: 0, deleted: 0, newLast30Days: 0 });
  const [page, setPage] = useState(1);
  const [pageSize] = useState(20);
  const [totalPages, setTotalPages] = useState(0);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [sort, setSort] = useState("createdAt");
  const [direction, setDirection] = useState("desc");
  const [registeredFrom, setRegisteredFrom] = useState("");
  const [registeredTo, setRegisteredTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<CustomerDetail | null>(null);
  const [notes, setNotes] = useState<CustomerNote[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [noteDraft, setNoteDraft] = useState("");
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingNoteContent, setEditingNoteContent] = useState("");
  const [confirmation, setConfirmation] = useState<Confirmation>(null);
  const [blockReason, setBlockReason] = useState("");
  const [view, setView] = useState<"CUSTOMERS" | "GUESTS">("CUSTOMERS");
  const [guestOrders, setGuestOrders] = useState<GuestOrderRow[]>([]);
  const [guestSearch, setGuestSearch] = useState("");
  const [guestLoading, setGuestLoading] = useState(false);
  const [guestError, setGuestError] = useState("");
  const [guestPage, setGuestPage] = useState(1);
  const [guestTotalPages, setGuestTotalPages] = useState(0);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError("");
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), q: search, status, sort, direction });
    if (registeredFrom) params.set("registeredFrom", registeredFrom);
    if (registeredTo) params.set("registeredTo", registeredTo);
    try {
      const response = await readJson<{ customers: CustomerRow[]; pagination: { totalPages: number }; stats: Stats }>(await fetch(`/api/v1/admin/customers?${params}`, { cache: "no-store" }));
      setCustomers(response.customers);
      setStats(response.stats);
      setTotalPages(response.pagination.totalPages);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to load customers.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, search, status, sort, direction, registeredFrom, registeredTo]);

  const loadGuestOrders = useCallback(async () => {
    setGuestLoading(true); setGuestError("");
    const params = new URLSearchParams({ page: String(guestPage), pageSize: String(pageSize), q: guestSearch });
    try {
      const response = await readJson<{ guestOrders: GuestOrderRow[]; pagination: { totalPages: number } }>(await fetch(`/api/v1/admin/customers/guests?${params}`, { cache: "no-store" }));
      setGuestOrders(response.guestOrders); setGuestTotalPages(response.pagination.totalPages);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to load guest checkout contacts.";
      setGuestError(message); toast.error(message);
    } finally { setGuestLoading(false); }
  }, [guestPage, pageSize, guestSearch]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadCustomers(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCustomers]);

  useEffect(() => {
    if (view !== "GUESTS") return;
    void Promise.resolve().then(() => loadGuestOrders());
  }, [loadGuestOrders, view]);

  const openDetail = async (customer: CustomerRow) => {
    setDetailLoading(true);
    setDetail({ ...customer, blockedAt: null, blockReason: null, deletedAt: null, addresses: [], orders: [], ordersVisible: canReadOrders, activity: [] });
    setEditing(false);
    try {
      const detailResponse = await fetch(`/api/v1/admin/customers/${customer.id}`, { cache: "no-store" });
      const detailData = await readJson<{ customer: CustomerDetail }>(detailResponse);
      setDetail(detailData.customer);
      if (canManageNotes) {
        const noteResponse = await fetch(`/api/v1/admin/customers/${customer.id}/notes`, { cache: "no-store" });
        const noteData = await readJson<{ notes: CustomerNote[] }>(noteResponse);
        setNotes(noteData.notes);
      } else {
        setNotes([]);
      }
      setEditName(detailData.customer.name);
      setEditPhone(detailData.customer.phone ?? "");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Unable to load customer details.");
      setDetail(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail) return;
    setSaving(true);
    try {
      await readJson(await fetch(`/api/v1/admin/customers/${detail.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: editName, phone: editPhone || null }),
      }));
      toast.success("Customer profile updated.");
      setEditing(false);
      await loadCustomers();
      const refreshed = await readJson<{ customer: CustomerDetail }>(await fetch(`/api/v1/admin/customers/${detail.id}`, { cache: "no-store" }));
      setDetail(refreshed.customer);
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not update this customer.");
    } finally {
      setSaving(false);
    }
  };

  const addNote = async (event: FormEvent) => {
    event.preventDefault();
    if (!detail || !noteDraft.trim()) return;
    setSaving(true);
    try {
      await readJson(await fetch(`/api/v1/admin/customers/${detail.id}/notes`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: noteDraft }),
      }));
      setNoteDraft("");
      const data = await readJson<{ notes: CustomerNote[] }>(await fetch(`/api/v1/admin/customers/${detail.id}/notes`, { cache: "no-store" }));
      setNotes(data.notes);
      toast.success("Internal note added.");
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not add the note.");
    } finally { setSaving(false); }
  };

  const saveNote = async (noteId: string) => {
    if (!detail) return;
    setSaving(true);
    try {
      await readJson(await fetch(`/api/v1/admin/customers/${detail.id}/notes/${noteId}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: editingNoteContent }),
      }));
      const data = await readJson<{ notes: CustomerNote[] }>(await fetch(`/api/v1/admin/customers/${detail.id}/notes`, { cache: "no-store" }));
      setNotes(data.notes);
      setEditingNoteId(null);
      toast.success("Internal note updated.");
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not update the note."); }
    finally { setSaving(false); }
  };

  const deleteNote = async (noteId: string) => {
    if (!detail) return;
    setSaving(true);
    try {
      await readJson(await fetch(`/api/v1/admin/customers/${detail.id}/notes/${noteId}`, { method: "DELETE" }));
      setNotes((current) => current.filter((note) => note.id !== noteId));
      toast.success("Internal note deleted.");
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not delete the note."); }
    finally { setSaving(false); }
  };

  const confirmStatusChange = async (event: FormEvent) => {
    event.preventDefault();
    if (!confirmation) return;
    setSaving(true);
    const { customer, action } = confirmation;
    try {
      await readJson(await fetch(`/api/v1/admin/customers/${customer.id}/${action === "BLOCK" ? "block" : "unblock"}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        ...(action === "BLOCK" ? { body: JSON.stringify({ reason: blockReason }) } : {}),
      }));
      toast.success(action === "BLOCK" ? "Customer blocked and active sessions revoked." : "Customer unblocked.");
      setConfirmation(null);
      setBlockReason("");
      setDetail(null);
      await loadCustomers();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Could not change customer status.");
    } finally { setSaving(false); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Customer type"><button type="button" role="tab" aria-selected={view === "CUSTOMERS"} onClick={() => setView("CUSTOMERS")} className={`min-h-9 border px-3 text-xs ${view === "CUSTOMERS" ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-600"}`}>Registered customers</button><button type="button" role="tab" aria-selected={view === "GUESTS"} onClick={() => setView("GUESTS")} className={`min-h-9 border px-3 text-xs ${view === "GUESTS" ? "border-stone-900 bg-stone-900 text-white" : "border-stone-200 bg-white text-stone-600"}`}>Guest checkout contacts</button></div>
      {view === "GUESTS" ? <section className="overflow-hidden rounded-lg border border-stone-200 bg-white"><div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"><div><h2 className="font-serif text-lg text-stone-900">Guest checkout contacts</h2><p className="mt-1 text-xs text-stone-500">Contact details entered when an order was placed. Repeated details are unverified and do not represent a merged identity.</p></div><button type="button" onClick={() => void loadGuestOrders()} disabled={guestLoading} className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-stone-200 px-3 text-xs text-stone-700 hover:bg-stone-50 disabled:opacity-50"><RefreshCw className={`size-3.5 ${guestLoading ? "animate-spin" : ""}`} />Refresh</button></div><div className="border-b border-stone-100 p-4"><label className="relative block max-w-md"><span className="sr-only">Search guest orders</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input value={guestSearch} onChange={(event) => { setGuestSearch(event.target.value); setGuestPage(1); }} placeholder="Name, email, phone or order number" className="h-10 w-full rounded-md border border-stone-200 pl-9 pr-3 text-xs outline-none focus:border-stone-400" /></label></div>{guestError && <p role="alert" className="m-4 border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{guestError}</p>}<div className="overflow-x-auto"><table className="w-full min-w-[820px] text-left"><thead className="bg-stone-50 text-[10px] uppercase tracking-[0.12em] text-stone-500"><tr><th className="px-5 py-3 font-medium">Checkout contact</th><th className="px-4 py-3 font-medium">Order</th><th className="px-4 py-3 font-medium">Items</th><th className="px-4 py-3 font-medium">Placed</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 text-right font-medium">Total</th></tr></thead><tbody className="divide-y divide-stone-100">{guestLoading ? <tr><td colSpan={6} className="px-5 py-12 text-center text-xs text-stone-500">Loading guest checkout records…</td></tr> : guestOrders.length === 0 ? <tr><td colSpan={6} className="px-5 py-12 text-center text-xs text-stone-500">No guest orders match these filters.</td></tr> : guestOrders.map((order) => <tr key={order.id} className="hover:bg-stone-50/70"><td className="px-5 py-3.5"><span className="block text-xs font-medium text-stone-900">{order.contactName}</span><span className="mt-1 block text-[11px] text-stone-500">{order.contactEmail}</span><span className="mt-1 block text-[10px] text-stone-400">{order.contactPhone}</span>{Math.max(order.possibleEmailMatchOrders, order.possiblePhoneMatchOrders) > 1 && <span className="mt-1 block text-[9px] text-amber-700">Possible unverified match · {Math.max(order.possibleEmailMatchOrders, order.possiblePhoneMatchOrders)} orders</span>}</td><td className="px-4 py-3.5 font-mono text-[11px] text-stone-700">{order.orderNumber}</td><td className="px-4 py-3.5 text-xs text-stone-600">{order.lineCount}</td><td className="px-4 py-3.5 text-xs text-stone-600">{formatDate(order.createdAt)}</td><td className="px-4 py-3.5 text-xs text-stone-600">{order.status.toLowerCase()}</td><td className="px-4 py-3.5 text-right text-xs font-medium text-stone-800">{new Intl.NumberFormat(undefined, { style: "currency", currency: order.currency }).format(order.total)}</td></tr>)}</tbody></table></div><div className="flex items-center justify-between border-t border-stone-100 px-4 py-3 text-xs text-stone-500 sm:px-5"><span>Page {guestPage} of {Math.max(1, guestTotalPages)}</span><div className="flex gap-2"><button type="button" aria-label="Previous guest orders" disabled={guestPage <= 1 || guestLoading} onClick={() => setGuestPage((current) => Math.max(1, current - 1))} className="rounded-md border border-stone-200 p-2 disabled:opacity-40"><ChevronLeft className="size-4" /></button><button type="button" aria-label="Next guest orders" disabled={guestPage >= guestTotalPages || guestLoading} onClick={() => setGuestPage((current) => current + 1)} className="rounded-md border border-stone-200 p-2 disabled:opacity-40"><ChevronRight className="size-4" /></button></div></div></section> : <>
      <section aria-label="Customer overview" className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <ManagementStatCard label="Total customers" value={stats.total} detail="Includes deleted history records" icon={UsersRound} />
        <ManagementStatCard label="Active customers" value={stats.active} detail="Can use their storefront account" icon={UserCheck} />
        <ManagementStatCard label="Blocked customers" value={stats.blocked} detail="Storefront access disabled" icon={UserX} />
        <ManagementStatCard label="Deleted accounts" value={stats.deleted} detail="Anonymized; order history retained" icon={UserX} />
        <ManagementStatCard label="New customers" value={stats.newLast30Days} detail="Registered in the last 30 days" icon={UserPlus} />
      </section>

      <section className="overflow-hidden rounded-lg border border-stone-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
          <div><h2 className="font-serif text-lg text-stone-900">Customer accounts</h2><p className="mt-1 text-xs text-stone-500">Search and review customer-only accounts.</p></div>
          <button type="button" onClick={() => void loadCustomers()} disabled={loading} className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-stone-200 px-3 text-xs text-stone-700 hover:bg-stone-50 disabled:opacity-50"><RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />Refresh</button>
        </div>
        <div className="grid gap-2 border-b border-stone-100 p-4 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_140px_150px_120px_150px_150px]">
          <label className="relative"><span className="sr-only">Search customers</span><Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-stone-400" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Name, email or phone" className="h-10 w-full rounded-md border border-stone-200 pl-9 pr-3 text-xs outline-none focus:border-stone-400" /></label>
          <select aria-label="Filter by customer status" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }} className="h-10 rounded-md border border-stone-200 bg-white px-3 text-xs"><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="BLOCKED">Blocked</option><option value="DELETED">Deleted</option></select>
          <select aria-label="Sort customers" value={sort} onChange={(event) => setSort(event.target.value)} className="h-10 rounded-md border border-stone-200 bg-white px-3 text-xs"><option value="createdAt">Registration date</option><option value="name">Name</option></select>
          <select aria-label="Sort direction" value={direction} onChange={(event) => setDirection(event.target.value)} className="h-10 rounded-md border border-stone-200 bg-white px-3 text-xs"><option value="desc">Newest first</option><option value="asc">Oldest first</option></select>
          <label className="flex h-10 items-center gap-2 rounded-md border border-stone-200 px-2.5 text-[10px] text-stone-500"><span>From</span><input aria-label="Registration start date" type="date" value={registeredFrom} onChange={(event) => { setRegisteredFrom(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-xs text-stone-700 outline-none" /></label>
          <label className="flex h-10 items-center gap-2 rounded-md border border-stone-200 px-2.5 text-[10px] text-stone-500"><span>To</span><input aria-label="Registration end date" type="date" value={registeredTo} onChange={(event) => { setRegisteredTo(event.target.value); setPage(1); }} className="min-w-0 flex-1 bg-transparent text-xs text-stone-700 outline-none" /></label>
        </div>
        {error && <div role="alert" className="m-4 rounded-md border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</div>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left">
            <thead className="bg-stone-50 text-[10px] uppercase tracking-[0.12em] text-stone-500"><tr><th className="px-5 py-3 font-medium">Customer</th><th className="px-4 py-3 font-medium">Phone</th><th className="px-4 py-3 font-medium">Verification</th><th className="px-4 py-3 font-medium">Registered</th><th className="px-4 py-3 font-medium">Status</th><th className="px-4 py-3 text-right font-medium">Action</th></tr></thead>
            <tbody className="divide-y divide-stone-100">
              {loading ? <tr><td colSpan={6} className="px-5 py-12 text-center text-xs text-stone-500">Loading customer accounts…</td></tr> : customers.length === 0 ? <tr><td colSpan={6} className="px-5 py-12 text-center text-xs text-stone-500">No customers match these filters.</td></tr> : customers.map((customer) => <tr key={customer.id} className="hover:bg-stone-50/70"><td className="px-5 py-3.5"><div className="flex items-center gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-500"><UserRound className="size-4" /></span><span className="min-w-0"><span className="block truncate text-xs font-medium text-stone-900">{customer.name}</span><span className="mt-1 block truncate text-[11px] text-stone-500">{customer.email}</span></span></div></td><td className="px-4 py-3.5 text-xs text-stone-600">{customer.phone || "—"}</td><td className="px-4 py-3.5"><span className={`rounded-full px-2 py-1 text-[10px] ${customer.emailVerified ? "bg-emerald-50 text-emerald-700" : "bg-stone-100 text-stone-600"}`}>{customer.emailVerified ? "Verified" : "Unverified"}</span></td><td className="px-4 py-3.5 text-xs text-stone-600">{formatDate(customer.createdAt)}</td><td className="px-4 py-3.5"><span className={`rounded-full px-2 py-1 text-[10px] ${customer.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : customer.status === "BLOCKED" ? "bg-rose-50 text-rose-700" : "bg-stone-200 text-stone-700"}`}>{customer.status === "ACTIVE" ? "Active" : customer.status === "BLOCKED" ? "Blocked" : "Deleted / anonymized"}</span></td><td className="px-4 py-3.5 text-right"><button type="button" onClick={() => void openDetail(customer)} className="rounded-md border border-stone-200 px-3 py-2 text-[11px] font-medium text-stone-700 hover:bg-white">View details</button></td></tr>)}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-stone-100 px-4 py-3 text-xs text-stone-500 sm:px-5"><span>Page {page} of {Math.max(1, totalPages)}</span><div className="flex gap-2"><button type="button" aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => setPage((current) => Math.max(1, current - 1))} className="rounded-md border border-stone-200 p-2 disabled:opacity-40"><ChevronLeft className="size-4" /></button><button type="button" aria-label="Next page" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)} className="rounded-md border border-stone-200 p-2 disabled:opacity-40"><ChevronRight className="size-4" /></button></div></div>
      </section>
      </>}

      {detail && !confirmation && <AdminDialog title="Customer details" description="Customer profile, delivery addresses, internal notes and recorded activity." onClose={() => setDetail(null)} size="xl">
        {detailLoading ? <div className="p-10 text-center text-sm text-stone-500">Loading customer details…</div> : <div className="space-y-6 p-5 sm:p-6">
          <section className="flex flex-col gap-3 border-b border-stone-100 pb-5 sm:flex-row sm:items-start sm:justify-between"><div><h3 className="font-serif text-xl text-stone-900">{detail.name}</h3><p className="mt-1 text-sm text-stone-600">{detail.email}</p><p className="mt-2 text-xs text-stone-500">Registered {formatDate(detail.createdAt)} · Email {detail.emailVerified ? "verified" : "not verified"}</p>{detail.status === "BLOCKED" && <p className="mt-2 text-xs text-rose-700">Blocked{detail.blockedAt ? ` on ${formatDate(detail.blockedAt)}` : ""}{detail.blockReason ? ` — ${detail.blockReason}` : ""}</p>}{detail.status === "DELETED" && <p className="mt-2 text-xs text-stone-600">Permanently deleted / anonymized{detail.deletedAt ? ` on ${formatDate(detail.deletedAt)}` : ""}. Historical Orders remain attached to this internal customer record.</p>}</div><div className="flex flex-wrap gap-2">{canUpdate && detail.status !== "DELETED" && <button type="button" onClick={() => setEditing((current) => !current)} className="rounded-md border border-stone-200 px-3 py-2 text-xs">{editing ? "Cancel edit" : "Edit profile"}</button>}{canBlock && detail.status !== "DELETED" && <button type="button" onClick={() => { setConfirmation({ customer: detail, action: detail.status === "ACTIVE" ? "BLOCK" : "UNBLOCK" }); setBlockReason(""); }} className={`rounded-md px-3 py-2 text-xs ${detail.status === "ACTIVE" ? "border border-rose-200 text-rose-700 hover:bg-rose-50" : "border border-stone-300 text-stone-700 hover:bg-stone-50"}`}>{detail.status === "ACTIVE" ? "Block customer" : "Unblock customer"}</button>}</div></section>

          {editing && canUpdate && <form onSubmit={saveProfile} className="grid gap-3 rounded-md border border-stone-200 bg-stone-50/60 p-4 sm:grid-cols-2"><label className="text-xs text-stone-600">Name<input required maxLength={100} value={editName} onChange={(event) => setEditName(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-900" /></label><label className="text-xs text-stone-600">Phone<input maxLength={40} value={editPhone} onChange={(event) => setEditPhone(event.target.value)} className="mt-1.5 h-10 w-full rounded-md border border-stone-200 bg-white px-3 text-sm text-stone-900" /></label><div className="sm:col-span-2 sm:text-right"><button type="submit" disabled={saving} className="rounded-md bg-stone-900 px-4 py-2.5 text-xs text-white disabled:opacity-50">{saving ? "Saving…" : "Save profile"}</button></div></form>}

          <section><h4 className="flex items-center gap-2 text-xs font-semibold text-stone-800"><MapPin className="size-4 text-stone-400" />Addresses <span className="font-normal text-stone-400">({detail.addresses.length})</span></h4>{detail.addresses.length ? <div className="mt-3 grid gap-3 sm:grid-cols-2">{detail.addresses.map((address) => <article key={address.id} className="rounded-md border border-stone-200 p-3"><div className="flex justify-between gap-2"><span className="text-xs font-medium text-stone-800">{address.label.toLowerCase()} · {address.fullName}</span>{address.isDefault && <span className="text-[10px] text-stone-500">Default</span>}</div><p className="mt-2 text-xs leading-5 text-stone-600">{address.addressLine1}{address.addressLine2 ? `, ${address.addressLine2}` : ""}<br />{address.city}{address.state ? `, ${address.state}` : ""} {address.postalCode}<br />{address.country}</p><p className="mt-1 text-[11px] text-stone-500">{address.phone}</p></article>)}</div> : <p className="mt-2 text-xs text-stone-500">No saved addresses.</p>}</section>

          {canReadOrders && detail.ordersVisible && <section><h4 className="text-xs font-semibold text-stone-800">Order history <span className="font-normal text-stone-400">({detail.orders.length})</span></h4>{detail.orders.length ? <div className="mt-3 space-y-3">{detail.orders.map((order) => <article key={order.id} className="overflow-hidden rounded-md border border-stone-200"><header className="flex flex-wrap items-center justify-between gap-3 bg-stone-50 px-4 py-3"><div><p className="font-mono text-xs text-stone-900">{order.orderNumber}</p><p className="mt-1 text-[10px] text-stone-500">{formatDate(order.createdAt)} · {order.status} · Payment {order.paymentStatus}</p></div><p className="text-xs font-semibold text-stone-900">{new Intl.NumberFormat(undefined, { style: "currency", currency: order.currency }).format(order.total)}</p></header><div className="grid gap-4 p-4 md:grid-cols-2"><div><p className="text-[9px] font-semibold uppercase tracking-wide text-stone-400">Order contact snapshot</p><p className="mt-2 text-xs text-stone-700">{order.contactName}</p><p className="mt-1 text-[11px] text-stone-500">{order.contactEmail} · {order.contactPhone}</p></div><div><p className="text-[9px] font-semibold uppercase tracking-wide text-stone-400">Shipping snapshot</p><p className="mt-2 text-xs text-stone-700">{order.shippingName} · {order.shippingPhone}</p><p className="mt-1 text-[11px] leading-5 text-stone-500">{order.shippingAddressLine1}{order.shippingAddressLine2 ? `, ${order.shippingAddressLine2}` : ""}<br />{[order.shippingCity, order.shippingState, order.shippingPostalCode, order.shippingCountry].filter(Boolean).join(", ")}</p></div></div><div className="divide-y divide-stone-100 border-t border-stone-100">{order.items.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"><div><p className="font-medium text-stone-800">{item.productTitle}</p><p className="mt-1 text-[10px] text-stone-500">{item.variantName}{item.sku ? ` · SKU ${item.sku}` : ""} · Qty {item.quantity}</p></div><p className="text-right text-stone-700">{new Intl.NumberFormat(undefined, { style: "currency", currency: order.currency }).format(item.lineTotal)}<span className="block mt-1 text-[10px] text-stone-400">{new Intl.NumberFormat(undefined, { style: "currency", currency: order.currency }).format(item.unitPrice)} each</span></p></div>)}</div></article>)}</div> : <p className="mt-2 text-xs text-stone-500">No recorded orders.</p>}</section>}

          {canManageNotes && <section><h4 className="flex items-center gap-2 text-xs font-semibold text-stone-800"><StickyNote className="size-4 text-stone-400" />Internal notes <span className="font-normal text-stone-400">({notes.length})</span></h4><form onSubmit={addNote} className="mt-3"><label htmlFor="customer-note" className="sr-only">Add internal note</label><textarea id="customer-note" value={noteDraft} onChange={(event) => setNoteDraft(event.target.value)} maxLength={5000} placeholder="Add a private note for the team…" className="min-h-20 w-full rounded-md border border-stone-200 p-3 text-xs outline-none focus:border-stone-400" /><div className="mt-2 text-right"><button disabled={saving || !noteDraft.trim()} className="rounded-md bg-stone-900 px-3 py-2 text-xs text-white disabled:opacity-40">Add note</button></div></form>{notes.length > 0 && <div className="mt-3 space-y-2">{notes.map((note) => <article key={note.id} className="rounded-md border border-stone-200 p-3">{editingNoteId === note.id ? <><textarea aria-label="Edit internal note" value={editingNoteContent} onChange={(event) => setEditingNoteContent(event.target.value)} maxLength={5000} className="min-h-20 w-full rounded border border-stone-200 p-2 text-xs" /><div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => setEditingNoteId(null)} className="px-2 py-1 text-xs">Cancel</button><button type="button" disabled={saving} onClick={() => void saveNote(note.id)} className="rounded bg-stone-900 px-3 py-1.5 text-xs text-white disabled:opacity-50">Save</button></div></> : <><p className="whitespace-pre-wrap text-xs leading-5 text-stone-700">{note.content}</p><div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-stone-400"><span>By {note.createdBy.name} · {formatDate(note.createdAt)}</span><span className="flex gap-3"><button type="button" onClick={() => { setEditingNoteId(note.id); setEditingNoteContent(note.content); }} className="underline underline-offset-2">Edit</button><button type="button" disabled={saving} onClick={() => void deleteNote(note.id)} className="text-rose-700 underline underline-offset-2">Delete</button></span></div></>}</article>)}</div>}</section>}

          <section><h4 className="flex items-center gap-2 text-xs font-semibold text-stone-800"><Activity className="size-4 text-stone-400" />Recorded activity</h4>{detail.activity.length ? <ul className="mt-3 space-y-2">{detail.activity.map((item) => <li key={item.id} className="border-l border-stone-200 pl-3"><p className="text-xs text-stone-700">{item.description}</p><p className="mt-1 text-[10px] text-stone-400">{item.actorName ?? "Admin"} · {formatDate(item.createdAt)}</p></li>)}</ul> : <p className="mt-2 text-xs text-stone-500">No recorded admin activity.</p>}</section>
        </div>}
      </AdminDialog>}

      {confirmation && <AdminDialog title={confirmation.action === "BLOCK" ? "Block customer" : "Unblock customer"} description={confirmation.action === "BLOCK" ? "The customer will lose storefront account access and active sessions will be revoked." : "The customer will be able to sign in again."} onClose={() => setConfirmation(null)} size="md"><form onSubmit={confirmStatusChange} className="space-y-4 p-5"><p className="text-sm text-stone-700">{confirmation.customer.name} · {confirmation.customer.email}</p>{confirmation.action === "BLOCK" && <label className="block text-xs text-stone-600">Reason for blocking<textarea required minLength={10} maxLength={500} value={blockReason} onChange={(event) => setBlockReason(event.target.value)} className="mt-1.5 min-h-24 w-full rounded-md border border-stone-200 p-3 text-sm outline-none focus:border-stone-400" placeholder="Explain why this account is being blocked" /></label>}<div className="flex justify-end gap-2"><button type="button" onClick={() => setConfirmation(null)} className="rounded-md border border-stone-200 px-3 py-2 text-xs">Cancel</button><button type="submit" disabled={saving || (confirmation.action === "BLOCK" && blockReason.trim().length < 10)} className={`rounded-md px-3 py-2 text-xs text-white disabled:opacity-50 ${confirmation.action === "BLOCK" ? "bg-rose-700" : "bg-stone-900"}`}>{saving ? "Saving…" : confirmation.action === "BLOCK" ? "Block customer" : "Unblock customer"}</button></div></form></AdminDialog>}
    </div>
  );
}
