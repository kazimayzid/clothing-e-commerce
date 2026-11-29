import GuestOrderTracker from "@/components/checkout/GuestOrderTracker";

export default async function GuestOrderPage({ params }: PageProps<"/guest-orders/[orderNumber]">) {
  const { orderNumber } = await params;
  return <main className="mx-auto min-h-[60vh] max-w-5xl px-4 py-10 sm:px-6"><GuestOrderTracker orderNumber={orderNumber} /></main>;
}
