"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ChevronLeft, ChevronRight, LoaderCircle, Pencil, Plus, RotateCcw, Search, TicketPercent } from "lucide-react";
import { toast } from "sonner";
import AdminDialog from "@/components/admin/management/AdminDialog";
import { apiResponseError, readApiResponse } from "@/lib/admin-api-response";

type DiscountType = "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";
type Rule = { productId?: string; categoryId?: string; ruleType: "INCLUDE" | "EXCLUDE" };
type CouponManagerOption = { id: string; name: string; email: string; isProtectedSuperAdmin: boolean; eligible: boolean };
type Coupon = { id: string; code: string; name: string; description: string | null; discountType: DiscountType; discountValue: number; currency: string | null; minimumSubtotal: number; maximumDiscountAmount: number | null; startsAt: string; expiresAt: string; usageLimit: number | null; usageCount: number; perCustomerUsageLimit: number | null; firstOrderOnly: boolean; allowGuestCustomers: boolean; isActive: boolean; archivedAt: string | null; products: Rule[]; categories: Rule[]; assignedSuperAdmins: Pick<CouponManagerOption, "id" | "name" | "email" | "isProtectedSuperAdmin">[]; redemptionsCount: number };
type Target = { id: string; title?: string; name?: string };
type CouponForm = { code: string; name: string; description: string; discountType: DiscountType; discountValue: string; currency: string; minimumSubtotal: string; maximumDiscountAmount: string; startsAt: string; expiresAt: string; usageLimit: string; perCustomerUsageLimit: string; firstOrderOnly: boolean; allowGuestCustomers: boolean; isActive: boolean; includedProductIds: string[]; excludedProductIds: string[]; includedCategoryIds: string[]; excludedCategoryIds: string[]; assignedSuperAdminIds: string[] };
type Redemption = { id: string; couponCode: string; discountType: DiscountType; discountAmount: number; eligibleSubtotal: number; currency: string; redeemedAt: string; order: { id: string; orderNumber: string; status: string; total: number } };

const money = (value: number, currency: string | null) => currency
  ? new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(value)
  : value.toFixed(2);
const toLocalInput = (value: string) => { const date = new Date(value); return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const emptyForm = (): CouponForm => ({ code: "", name: "", description: "", discountType: "PERCENTAGE", discountValue: "10", currency: "", minimumSubtotal: "0", maximumDiscountAmount: "", startsAt: toLocalInput(new Date().toISOString()), expiresAt: toLocalInput(new Date(Date.now() + 30 * 86400000).toISOString()), usageLimit: "", perCustomerUsageLimit: "", firstOrderOnly: false, allowGuestCustomers: true, isActive: true, includedProductIds: [], excludedProductIds: [], includedCategoryIds: [], excludedCategoryIds: [], assignedSuperAdminIds: [] });
const inputClass = "mt-1.5 h-10 w-full rounded-md border border-stone-200 bg-white px-3 text-xs text-stone-800 outline-none focus:border-stone-500";

export default function AdminCouponsManagement({ canManage, currentUserId, isSuperAdmin, isProtectedSuperAdmin }: { canManage: boolean; currentUserId: string; isSuperAdmin: boolean; isProtectedSuperAdmin: boolean }) {
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("ALL");
  const [discountType, setDiscountType] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Coupon | null | undefined>(undefined);
  const [form, setForm] = useState<CouponForm>(emptyForm);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);
  const [products, setProducts] = useState<Target[]>([]);
  const [categories, setCategories] = useState<Target[]>([]);
  const [superAdmins, setSuperAdmins] = useState<CouponManagerOption[]>([]);
  const [managerSearch, setManagerSearch] = useState("");
  const [managerOptionsLoading, setManagerOptionsLoading] = useState(false);
  const [historyCoupon, setHistoryCoupon] = useState<Coupon | null>(null);
  const [redemptions, setRedemptions] = useState<Redemption[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const historyRequest = useRef(0);
  const [pendingStateActions, setPendingStateActions] = useState<Map<string, "activate" | "deactivate" | "archive" | "restore">>(new Map());
  const pendingStateActionsRef = useRef(new Map<string, "activate" | "deactivate" | "archive" | "restore">());
  const [editLoadingIds, setEditLoadingIds] = useState<Set<string>>(new Set());
  const editLoadingIdsRef = useRef(new Set<string>());
  const editRequest = useRef(0);

  const query = useMemo(() => { const params = new URLSearchParams({ page: String(page), pageSize: "20", status }); if (search.trim()) params.set("q", search.trim()); if (discountType) params.set("discountType", discountType); return params.toString(); }, [page, status, search, discountType]);
  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true); setError("");
    try {
      const response = await fetch(`/api/v1/admin/coupons?${query}`, { cache: "no-store", signal });
      const body = await readApiResponse(response);
      if (!response.ok) throw new Error(apiResponseError(body, `Could not load coupons (HTTP ${response.status}).`));
      if (!Array.isArray(body.coupons) || !body.pagination || typeof body.pagination !== "object" || !("totalPages" in body.pagination)) throw new Error("Coupon response is incomplete.");
      setCoupons(body.coupons as Coupon[]);
      setTotalPages(Number(body.pagination.totalPages) || 1);
    } catch (cause) {
      if (cause instanceof DOMException && cause.name === "AbortError") return;
      setError(cause instanceof Error ? cause.message : "Could not load coupons.");
    } finally { if (!signal?.aborted) setLoading(false); }
  }, [query]);

  useEffect(() => { const controller = new AbortController(); const timer = window.setTimeout(() => void load(controller.signal), search ? 250 : 0); return () => { window.clearTimeout(timer); controller.abort(); }; }, [load, search]);

  useEffect(() => {
    if (editing === undefined) return;
    const controller = new AbortController();
    const optionsUrl = new URL("/api/v1/admin/coupons/options", window.location.origin);
    if (editing) optionsUrl.searchParams.set("couponId", editing.id);
    void (async () => {
      const response = await fetch(optionsUrl, { cache: "no-store", signal: controller.signal });
      const options = await readApiResponse(response);
      if (!response.ok) throw new Error(apiResponseError(options, "Could not load coupon options."));
      if (controller.signal.aborted) return;
      setProducts(Array.isArray(options.products) ? options.products.map((row: { id: string; title: string }) => ({ id: row.id, title: row.title })) : []);
      setCategories(Array.isArray(options.categories) ? options.categories.map((row: { id: string; name: string }) => ({ id: row.id, name: row.name })) : []);
      const managers = Array.isArray(options.superAdmins) ? options.superAdmins as CouponManagerOption[] : [];
      setSuperAdmins(managers);
      if (!editing) {
        const protectedAdmin = managers.find(({ isProtectedSuperAdmin, eligible }) => isProtectedSuperAdmin && eligible);
        if (protectedAdmin) setForm((current) => current.assignedSuperAdminIds.length ? current : { ...current, assignedSuperAdminIds: [protectedAdmin.id] });
      }
    })().catch((cause: unknown) => { if (!controller.signal.aborted) toast.error(cause instanceof Error ? cause.message : "Could not load coupon options."); }).finally(() => { if (!controller.signal.aborted) setManagerOptionsLoading(false); });
    return () => controller.abort();
  }, [editing]);

  function openCreate() { editRequest.current += 1; setForm(emptyForm()); setManagerOptionsLoading(true); setEditing(null); }
  async function openEdit(coupon: Coupon) {
    if (editLoadingIdsRef.current.has(coupon.id)) return;
    const requestId = ++editRequest.current;
    editLoadingIdsRef.current.add(coupon.id);
    setEditLoadingIds(new Set(editLoadingIdsRef.current));
    try {
      const response = await fetch(`/api/v1/admin/coupons/${coupon.id}`, { cache: "no-store" });
      const body = await readApiResponse(response);
      if (!response.ok || !body.coupon) throw new Error(apiResponseError(body, "Could not load coupon details."));
      if (requestId !== editRequest.current) return;
      const saved = body.coupon as Coupon;
      setForm({ code: saved.code, name: saved.name, description: saved.description ?? "", discountType: saved.discountType, discountValue: String(saved.discountValue), currency: saved.currency ?? "", minimumSubtotal: String(saved.minimumSubtotal), maximumDiscountAmount: saved.maximumDiscountAmount === null ? "" : String(saved.maximumDiscountAmount), startsAt: toLocalInput(saved.startsAt), expiresAt: toLocalInput(saved.expiresAt), usageLimit: saved.usageLimit === null ? "" : String(saved.usageLimit), perCustomerUsageLimit: saved.perCustomerUsageLimit === null ? "" : String(saved.perCustomerUsageLimit), firstOrderOnly: saved.firstOrderOnly, allowGuestCustomers: saved.allowGuestCustomers, isActive: saved.isActive, includedProductIds: saved.products.filter((rule) => rule.ruleType === "INCLUDE").map((rule) => rule.productId!).filter(Boolean), excludedProductIds: saved.products.filter((rule) => rule.ruleType === "EXCLUDE").map((rule) => rule.productId!).filter(Boolean), includedCategoryIds: saved.categories.filter((rule) => rule.ruleType === "INCLUDE").map((rule) => rule.categoryId!).filter(Boolean), excludedCategoryIds: saved.categories.filter((rule) => rule.ruleType === "EXCLUDE").map((rule) => rule.categoryId!).filter(Boolean), assignedSuperAdminIds: saved.assignedSuperAdmins.map(({ id }) => id) });
      setManagerOptionsLoading(true);
      setEditing(saved);
    } catch (cause) { if (requestId === editRequest.current) toast.error(cause instanceof Error ? cause.message : "Could not load coupon details."); }
    finally { editLoadingIdsRef.current.delete(coupon.id); setEditLoadingIds(new Set(editLoadingIdsRef.current)); }
  }

  function update<K extends keyof CouponForm>(key: K, value: CouponForm[K]) { setForm((current) => ({ ...current, [key]: value })); }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveLock.current) return;
    saveLock.current = true;
    setSaving(true);
    try {
      const needsCurrency = form.discountType === "FIXED_AMOUNT" || Boolean(form.maximumDiscountAmount) || Number(form.minimumSubtotal) > 0;
      const payload = { ...form, discountValue: form.discountType === "FREE_SHIPPING" ? undefined : form.discountValue, currency: needsCurrency ? form.currency.toUpperCase() : null, maximumDiscountAmount: form.maximumDiscountAmount || null, usageLimit: form.usageLimit ? Number(form.usageLimit) : null, perCustomerUsageLimit: form.perCustomerUsageLimit ? Number(form.perCustomerUsageLimit) : null, startsAt: new Date(form.startsAt).toISOString(), expiresAt: new Date(form.expiresAt).toISOString() };
      const response = await fetch(editing ? `/api/v1/admin/coupons/${editing.id}` : "/api/v1/admin/coupons", { method: editing ? "PATCH" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = await readApiResponse(response);
      if (!response.ok) throw new Error(apiResponseError(body, "Could not save coupon."));
      toast.success(editing ? "Coupon updated" : "Coupon created"); setEditing(undefined); await load();
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : "Could not save coupon."); }
    finally { saveLock.current = false; setSaving(false); }
  }

  async function changeState(coupon: Coupon, action: "activate" | "deactivate" | "archive" | "restore") {
    if (action === "archive" && !window.confirm(`Archive ${coupon.code}? It will stop being usable but all redemption and order history will be retained.`)) return;
    if (pendingStateActionsRef.current.has(coupon.id)) return;
    pendingStateActionsRef.current.set(coupon.id, action);
    setPendingStateActions(new Map(pendingStateActionsRef.current));
    try {
      const response = await fetch(`/api/v1/admin/coupons/${coupon.id}/state`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: action }) });
      const body = await readApiResponse(response);
      if (!response.ok) throw new Error(apiResponseError(body, `Could not ${action} coupon.`));
      toast.success(action === "archive" ? "Coupon archived" : action === "restore" ? "Coupon restored" : action === "activate" ? "Coupon activated" : "Coupon deactivated");
      await load();
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : `Could not ${action} coupon.`); }
    finally { pendingStateActionsRef.current.delete(coupon.id); setPendingStateActions(new Map(pendingStateActionsRef.current)); }
  }

  async function viewHistory(coupon: Coupon) {
    const requestId = ++historyRequest.current;
    setHistoryCoupon(coupon); setHistoryLoading(true); setRedemptions([]);
    try {
      const response = await fetch(`/api/v1/admin/coupons/${coupon.id}/redemptions?page=1&pageSize=50`, { cache: "no-store" });
      const body = await readApiResponse(response);
      if (!response.ok) throw new Error(apiResponseError(body, "Could not load coupon usage."));
      if (requestId === historyRequest.current) setRedemptions(Array.isArray(body.redemptions) ? body.redemptions as Redemption[] : []);
    } catch (cause) { if (requestId === historyRequest.current) toast.error(cause instanceof Error ? cause.message : "Could not load coupon usage."); }
    finally { if (requestId === historyRequest.current) setHistoryLoading(false); }
  }

  const setIds = (key: "includedProductIds" | "excludedProductIds" | "includedCategoryIds" | "excludedCategoryIds", value: string[]) => update(key, value);
  const selectClass = inputClass;
  const targetPicker = (label: string, key: "includedProductIds" | "excludedProductIds" | "includedCategoryIds" | "excludedCategoryIds", rows: Target[]) => <label className="text-[10px] font-medium text-stone-600">{label}<select multiple value={form[key]} onChange={(event) => setIds(key, Array.from(event.currentTarget.selectedOptions, (option) => option.value))} className={`${selectClass} h-24 py-2`}><option value="" disabled>Select one or more (Ctrl/Cmd for multiple)</option>{rows.map((row) => <option key={row.id} value={row.id}>{row.title ?? row.name}</option>)}</select></label>;
  const visibleManagerOptions = superAdmins.filter(({ name, email }) => `${name} ${email}`.toLowerCase().includes(managerSearch.trim().toLowerCase()));
  const canManageCoupon = (coupon: Coupon) => isProtectedSuperAdmin || (canManage && (!isSuperAdmin || coupon.assignedSuperAdmins.some(({ id }) => id === currentUserId)));

  return <section className="rounded-lg border border-stone-200 bg-white">
    <div className="flex flex-col gap-4 border-b border-stone-200 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <div><h2 className="font-serif text-xl text-stone-900">Coupon management</h2><p className="mt-1 text-xs text-stone-500">Create offers, manage validity, and review order redemptions.</p></div>
      {canManage && <button type="button" onClick={openCreate} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-stone-900 px-4 text-xs font-semibold text-white hover:bg-stone-700"><Plus className="size-4" />Create coupon</button>}
    </div>
    <div className="grid gap-3 border-b border-stone-100 p-4 md:grid-cols-[minmax(200px,1fr)_180px_190px]">
      <label className="relative"><span className="sr-only">Search coupons</span><Search className="absolute left-3 top-3 size-4 text-stone-400" /><input value={search} onChange={(event) => { setPage(1); setSearch(event.target.value); }} placeholder="Search code or name" className="h-10 w-full rounded-md border border-stone-200 pl-9 pr-3 text-xs outline-none focus:border-stone-500" /></label>
      <select aria-label="Filter coupon status" value={status} onChange={(event) => { setPage(1); setStatus(event.target.value); }} className="h-10 rounded-md border border-stone-200 px-3 text-xs"><option value="ALL">All statuses</option><option value="ACTIVE">Active</option><option value="INACTIVE">Inactive</option><option value="ARCHIVED">Archived</option></select>
      <select aria-label="Filter discount type" value={discountType} onChange={(event) => { setPage(1); setDiscountType(event.target.value); }} className="h-10 rounded-md border border-stone-200 px-3 text-xs"><option value="">All discount types</option><option value="PERCENTAGE">Percentage</option><option value="FIXED_AMOUNT">Fixed amount</option><option value="FREE_SHIPPING">Free shipping</option></select>
    </div>
    {error && <div role="alert" className="m-4 rounded border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}<button type="button" onClick={() => void load()} className="ml-2 underline">Retry</button></div>}
    <div className="overflow-x-auto">
      <table className="w-full min-w-[880px] border-collapse text-left text-xs">
        <thead className="bg-stone-50 text-[10px] uppercase tracking-wider text-stone-500"><tr><th className="px-4 py-3">Coupon</th><th className="px-4 py-3">Discount</th><th className="px-4 py-3">Minimum</th><th className="px-4 py-3">Usage</th><th className="px-4 py-3">Validity</th><th className="px-4 py-3">Status</th><th className="px-4 py-3 text-right">Actions</th></tr></thead>
      <tbody className="divide-y divide-stone-100">
        {loading ? <tr><td colSpan={7} className="px-4 py-12 text-center text-stone-500"><LoaderCircle className="mr-2 inline size-4 animate-spin" />Loading coupons…</td></tr> : coupons.length ? coupons.map((coupon) => {
          const stateAction = pendingStateActions.get(coupon.id);
          const editLoading = editLoadingIds.has(coupon.id);
          const historyLoadingForCoupon = historyLoading && historyCoupon?.id === coupon.id;
          const canManageThisCoupon = canManageCoupon(coupon);
          return <tr key={coupon.id} className="align-top hover:bg-stone-50/50">
            <td className="px-4 py-4"><span className="font-mono font-semibold text-stone-900">{coupon.code}</span><p className="mt-1 max-w-52 truncate text-stone-500">{coupon.name}</p></td>
            <td className="px-4 py-4 text-stone-700">{coupon.discountType === "PERCENTAGE" ? `${coupon.discountValue}%` : coupon.discountType === "FREE_SHIPPING" ? "Free shipping" : money(coupon.discountValue, coupon.currency)}{coupon.maximumDiscountAmount !== null && <p className="mt-1 text-[10px] text-stone-400">Cap {money(coupon.maximumDiscountAmount, coupon.currency)}</p>}</td>
            <td className="px-4 py-4 text-stone-700">{money(coupon.minimumSubtotal, coupon.currency)}</td>
            <td className="px-4 py-4 text-stone-700">{coupon.usageCount}{coupon.usageLimit === null ? " / ∞" : ` / ${coupon.usageLimit}`}<button type="button" disabled={historyLoadingForCoupon} aria-busy={historyLoadingForCoupon} onClick={() => void viewHistory(coupon)} className="mt-1 inline-flex items-center gap-1 text-[10px] text-stone-500 underline disabled:cursor-wait disabled:opacity-60">{historyLoadingForCoupon && <LoaderCircle className="size-3 animate-spin" />}View usage ({coupon.redemptionsCount})</button></td>
            <td className="px-4 py-4 text-stone-600">{new Date(coupon.startsAt).toLocaleDateString()}<span className="mx-1 text-stone-400">–</span>{new Date(coupon.expiresAt).toLocaleDateString()}</td>
            <td className="px-4 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-medium ${coupon.archivedAt ? "bg-stone-100 text-stone-500" : coupon.isActive ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"}`}>{coupon.archivedAt ? "Archived" : coupon.isActive ? "Active" : "Inactive"}</span></td>
            <td className="px-4 py-4"><div className="flex justify-end gap-2">
              {canManageThisCoupon && !coupon.archivedAt && <>
                <button type="button" title={editLoading ? "Loading coupon details" : "Edit coupon"} aria-label={editLoading ? "Loading coupon details" : `Edit coupon ${coupon.code}`} aria-busy={editLoading} disabled={editLoading} onClick={() => void openEdit(coupon)} className="inline-flex size-9 items-center justify-center rounded border border-stone-200 text-stone-600 hover:bg-white disabled:cursor-wait disabled:opacity-60">{editLoading ? <LoaderCircle className="size-3.5 animate-spin" /> : <Pencil className="size-3.5" />}</button>
                <button type="button" disabled={Boolean(stateAction)} aria-busy={stateAction === "activate" || stateAction === "deactivate"} title={coupon.isActive ? "Deactivate coupon" : "Activate coupon"} onClick={() => void changeState(coupon, coupon.isActive ? "deactivate" : "activate")} className="inline-flex h-9 min-w-28 items-center justify-center gap-1.5 rounded border border-stone-200 px-2.5 py-2 text-[10px] text-stone-600 disabled:cursor-wait disabled:opacity-50">{(stateAction === "activate" || stateAction === "deactivate") && <LoaderCircle className="size-3 animate-spin" />}{stateAction === "activate" || stateAction === "deactivate" ? "Updating..." : coupon.isActive ? "Deactivate" : "Activate"}</button>
                <button type="button" disabled={Boolean(stateAction)} aria-busy={stateAction === "archive"} title={stateAction === "archive" ? "Archiving coupon" : "Archive coupon"} aria-label={stateAction === "archive" ? `Archiving coupon ${coupon.code}` : `Archive coupon ${coupon.code}`} onClick={() => void changeState(coupon, "archive")} className="inline-flex size-9 items-center justify-center rounded border border-stone-200 text-stone-500 hover:text-rose-700 disabled:cursor-wait disabled:opacity-50">{stateAction === "archive" ? <LoaderCircle className="size-3.5 animate-spin" /> : <Archive className="size-3.5" />}</button>
              </>}
              {coupon.archivedAt && canManageThisCoupon && <button type="button" disabled={Boolean(stateAction)} aria-busy={stateAction === "restore"} onClick={() => void changeState(coupon, "restore")} className="inline-flex h-9 min-w-24 items-center justify-center gap-1 rounded border border-stone-200 px-2.5 py-2 text-[10px] text-stone-600 disabled:cursor-wait disabled:opacity-50">{stateAction === "restore" ? <><LoaderCircle className="size-3 animate-spin" />Restoring...</> : <><RotateCcw className="size-3" />Restore</>}</button>}
            </div></td>
          </tr>;
        }) : <tr><td colSpan={7} className="px-4 py-14 text-center"><TicketPercent className="mx-auto size-6 text-stone-300" /><p className="mt-3 text-sm font-medium text-stone-700">No coupons found</p><p className="mt-1 text-xs text-stone-500">Adjust filters or create a new coupon.</p></td></tr>}
      </tbody>
      </table>
    </div>
    <footer className="flex items-center justify-between gap-3 border-t border-stone-100 px-4 py-3 text-xs text-stone-500"><span>Page {page} of {totalPages}</span><div className="flex gap-2"><button type="button" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)} className="rounded border border-stone-200 p-2 disabled:opacity-40"><ChevronLeft className="size-4" /></button><button type="button" disabled={page >= totalPages || loading} onClick={() => setPage((current) => current + 1)} className="rounded border border-stone-200 p-2 disabled:opacity-40"><ChevronRight className="size-4" /></button></div></footer>

    {editing !== undefined && <AdminDialog title={editing ? "Edit coupon" : "Create coupon"} description="Discounts are recalculated and redeemed securely during checkout." onClose={() => { if (!saving) setEditing(undefined); }} size="xl"><form onSubmit={(event) => void save(event)} className="grid gap-4 p-5 md:grid-cols-2">
      <label className="text-[10px] font-medium text-stone-600">Coupon code<input required maxLength={32} value={form.code} onChange={(event) => update("code", event.target.value.toUpperCase())} className={inputClass} /></label><label className="text-[10px] font-medium text-stone-600">Campaign name<input required maxLength={120} value={form.name} onChange={(event) => update("name", event.target.value)} placeholder="e.g. Winter Wallet Sale Campaign" aria-describedby="coupon-campaign-name-help" className={inputClass} /><span id="coupon-campaign-name-help" className="mt-1.5 block text-[10px] font-normal leading-relaxed text-stone-500">Internal name used to identify this promotional campaign in the Admin Dashboard.</span></label>
      <label className="text-[10px] font-medium text-stone-600">Discount type<select value={form.discountType} onChange={(event) => { const value = event.target.value as DiscountType; update("discountType", value); if (value !== "PERCENTAGE") update("maximumDiscountAmount", ""); if (value === "FREE_SHIPPING") update("discountValue", "0"); }} className={inputClass}><option value="PERCENTAGE">Percentage</option><option value="FIXED_AMOUNT">Fixed amount</option><option value="FREE_SHIPPING">Free shipping</option></select></label>
      {form.discountType === "FREE_SHIPPING" ? <p className="rounded-md border border-stone-200 bg-stone-50 p-3 text-xs leading-relaxed text-stone-600 md:col-span-2">This coupon waives the configured shipping charge only. It does not reduce the merchandise subtotal.</p> : <div className="grid gap-2"><label className="text-[10px] font-medium text-stone-600">{form.discountType === "PERCENTAGE" ? "Percentage off" : "Fixed amount off"}<input required min="0" step="0.01" value={form.discountValue} onChange={(event) => update("discountValue", event.target.value)} className={inputClass} /></label><p className="text-[10px] text-stone-500">Applies to eligible merchandise only; shipping is not discounted.</p></div>}
      <label className="text-[10px] font-medium text-stone-600">Minimum eligible subtotal<input required min="0" step="0.01" value={form.minimumSubtotal} onChange={(event) => update("minimumSubtotal", event.target.value)} className={inputClass} /></label>{form.discountType === "PERCENTAGE" && <label className="text-[10px] font-medium text-stone-600">Maximum discount cap (optional)<input min="0" step="0.01" value={form.maximumDiscountAmount} onChange={(event) => update("maximumDiscountAmount", event.target.value)} className={inputClass} /></label>}{(form.discountType === "FIXED_AMOUNT" || form.maximumDiscountAmount || Number(form.minimumSubtotal) > 0) && <label className="text-[10px] font-medium text-stone-600">Currency<input required minLength={3} maxLength={3} value={form.currency} onChange={(event) => update("currency", event.target.value.toUpperCase())} className={inputClass} /></label>}
      <label className="text-[10px] font-medium text-stone-600">Starts at<input required type="datetime-local" value={form.startsAt} onChange={(event) => update("startsAt", event.target.value)} className={inputClass} /></label><label className="text-[10px] font-medium text-stone-600">Expires at<input required type="datetime-local" value={form.expiresAt} onChange={(event) => update("expiresAt", event.target.value)} className={inputClass} /></label>
      <label className="text-[10px] font-medium text-stone-600">Overall usage limit (blank = unlimited)<input min="1" step="1" type="number" value={form.usageLimit} onChange={(event) => update("usageLimit", event.target.value)} className={inputClass} /></label><label className="text-[10px] font-medium text-stone-600">Per customer limit (blank = unlimited)<input min="1" step="1" type="number" value={form.perCustomerUsageLimit} onChange={(event) => update("perCustomerUsageLimit", event.target.value)} className={inputClass} /></label>
      <div className="flex flex-wrap gap-x-5 gap-y-3 text-xs text-stone-700 md:col-span-2"><label className="flex items-center gap-2"><input type="checkbox" checked={form.firstOrderOnly} onChange={(event) => update("firstOrderOnly", event.target.checked)} />First order only</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.allowGuestCustomers} onChange={(event) => update("allowGuestCustomers", event.target.checked)} />Allow guest checkout</label><label className="flex items-center gap-2"><input type="checkbox" checked={form.isActive} onChange={(event) => update("isActive", event.target.checked)} />Active</label></div>
      <label className="text-[10px] font-medium text-stone-600 md:col-span-2">Description (optional)<textarea rows={2} maxLength={5000} value={form.description} onChange={(event) => update("description", event.target.value)} className="mt-1.5 w-full rounded-md border border-stone-200 p-3 text-xs outline-none focus:border-stone-500" /></label>
      <div className="grid gap-4 border-t border-stone-100 pt-4 md:col-span-2 md:grid-cols-2"><h3 className="text-xs font-semibold text-stone-800 md:col-span-2">Product and category eligibility</h3>{targetPicker("Included products (optional)", "includedProductIds", products)}{targetPicker("Excluded products", "excludedProductIds", products)}{targetPicker("Included categories (optional)", "includedCategoryIds", categories)}{targetPicker("Excluded categories", "excludedCategoryIds", categories)}<p className="text-[10px] leading-relaxed text-stone-500 md:col-span-2">When any include target is set, at least one included product or category must match. Exclusions always take priority; category rules include descendant categories.</p></div>
      <section className="grid gap-3 border-t border-stone-100 pt-4 md:col-span-2" aria-labelledby="coupon-managers-heading"><div><h3 id="coupon-managers-heading" className="text-xs font-semibold text-stone-800">Assigned Super Admins</h3><p className="mt-1 text-[10px] leading-relaxed text-stone-500">Only the Protected Super Admin and Super Admin accounts explicitly granted coupons:manage through RBAC can be newly assigned. Assigned status alone does not grant permission.</p></div><label className="relative"><span className="sr-only">Search Super Admins</span><Search className="absolute left-3 top-3 size-4 text-stone-400" /><input type="search" value={managerSearch} onChange={(event) => setManagerSearch(event.target.value)} placeholder="Search by name or email" className="h-10 w-full rounded-md border border-stone-200 pl-9 pr-3 text-xs outline-none focus:border-stone-500" /></label><div role="group" aria-label="Coupon Super Admin assignments" className="max-h-44 space-y-1 overflow-y-auto rounded-md border border-stone-200 p-2">{visibleManagerOptions.length ? visibleManagerOptions.map((manager) => { const selected = form.assignedSuperAdminIds.includes(manager.id); return <label key={manager.id} className="flex cursor-pointer items-start gap-2 rounded px-2 py-2 text-xs hover:bg-stone-50"><input type="checkbox" checked={selected} disabled={!manager.eligible && !selected} onChange={(event) => update("assignedSuperAdminIds", event.target.checked ? [...new Set([...form.assignedSuperAdminIds, manager.id])] : form.assignedSuperAdminIds.filter((id) => id !== manager.id))} className="mt-0.5" /><span className="min-w-0 flex-1"><span className="block font-medium text-stone-800">{manager.name}{manager.isProtectedSuperAdmin && <span className="ml-2 rounded bg-stone-900 px-1.5 py-0.5 text-[9px] text-white">Protected</span>}</span><span className="block text-[10px] text-stone-500">{manager.email}</span>{!manager.eligible && selected && <span className="mt-1 block text-[10px] text-amber-700">Permission unavailable; historical assignment retained. Uncheck to remove.</span>}</span></label>; }) : <p className="p-3 text-xs text-stone-500">No matching eligible Super Admins were found.</p>}</div>{form.assignedSuperAdminIds.length === 0 && <p role="alert" className="text-[10px] text-rose-700">Assign at least one eligible Super Admin.</p>}</section>
      <div className="flex justify-end gap-2 border-t border-stone-100 pt-4 md:col-span-2"><button type="button" disabled={saving} onClick={() => setEditing(undefined)} className="h-10 rounded-md border border-stone-200 px-4 text-xs text-stone-600 disabled:opacity-50">Cancel</button><button type="submit" disabled={saving || managerOptionsLoading || form.assignedSuperAdminIds.length === 0} aria-busy={saving || managerOptionsLoading} className="inline-flex h-10 min-w-36 items-center justify-center gap-2 rounded-md bg-stone-900 px-5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">{(saving || managerOptionsLoading) && <LoaderCircle className="size-3.5 animate-spin" />}{saving ? editing ? "Updating..." : "Creating..." : managerOptionsLoading ? "Loading assignments..." : editing ? "Save changes" : "Create coupon"}</button></div>
    </form></AdminDialog>}

    {historyCoupon && <AdminDialog title={`Usage history · ${historyCoupon.code}`} description="Redemption records are retained with the associated order snapshot." onClose={() => setHistoryCoupon(null)} size="lg"><div className="p-5">{historyLoading ? <p className="py-8 text-center text-xs text-stone-500"><LoaderCircle className="mr-2 inline size-4 animate-spin" />Loading history…</p> : redemptions.length ? <div className="divide-y divide-stone-100">{redemptions.map((redemption) => <article key={redemption.id} className="grid gap-2 py-3 text-xs sm:grid-cols-[1fr_auto]"><div><a href={`/admin/dashboard?view=orders&order=${encodeURIComponent(redemption.order.id)}`} className="font-medium text-stone-900 underline underline-offset-2">{redemption.order.orderNumber}</a><p className="mt-1 text-[10px] text-stone-500">{new Date(redemption.redeemedAt).toLocaleString()} · {redemption.order.status}</p></div><div className="text-left sm:text-right"><p className="font-medium text-stone-800">−{money(redemption.discountAmount, redemption.currency)}</p><p className="mt-1 text-[10px] text-stone-500">Order {money(redemption.order.total, redemption.currency)}</p></div></article>)}</div> : <p className="py-10 text-center text-xs text-stone-500">No redemptions recorded yet.</p>}</div></AdminDialog>}
  </section>;
}
