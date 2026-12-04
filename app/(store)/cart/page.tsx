import CartPageContent from "@/components/cart/CartPageContent";
import { getCheckoutConfig } from "@/lib/checkout-config";

export default function CartPage() {
  const config = getCheckoutConfig(process.env);
  const configuredShippingAmount = config ? Number(config.shippingAmount) : null;
  return <CartPageContent configuredShippingAmount={configuredShippingAmount} />;
}
