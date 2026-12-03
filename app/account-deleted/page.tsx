import Link from "next/link";

export default function AccountDeletedPage() {
  return <main className="mx-auto flex min-h-[65vh] max-w-2xl flex-col items-center justify-center px-5 py-16 text-center">
    <p className="text-[10px] tracking-[0.2em] text-[#9b7a3b]">LUNECRAFT ACCOUNT</p>
    <h1 className="mt-4 font-serif text-3xl text-stone-900">Your account has been deleted</h1>
    <p className="mt-4 max-w-lg text-sm leading-6 text-stone-600">Your sign-in credentials and personal account details have been removed. Order records and the information required to administer past purchases are retained for business history.</p>
    <Link href="/" className="mt-7 inline-flex min-h-11 items-center justify-center bg-stone-900 px-5 text-xs font-medium text-white">Return to the store</Link>
  </main>;
}
