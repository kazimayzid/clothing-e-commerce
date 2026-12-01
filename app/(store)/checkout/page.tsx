import CheckoutForm from "@/components/checkout/CheckoutForm";
import { getCheckoutConfig } from "@/lib/checkout-config";

export default function CheckoutPage() {
  const config = getCheckoutConfig(process.env);
  return <CheckoutForm config={config} />;
}
