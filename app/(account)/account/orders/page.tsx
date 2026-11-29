import AccountPageHeader from "@/components/account/AccountPageHeader";
import OrdersClient from "@/components/account/OrdersClient";
import { requireCustomer } from "@/lib/dal";
import { getCustomerOrders } from "@/lib/customer-account-data";

export default async function OrdersPage() {
  const session = await requireCustomer();
  const orders = await getCustomerOrders(session.user.id);
  return (
    <>
      <AccountPageHeader title="My Orders" description="Follow your current deliveries and revisit pieces from seasons past." aside={<span className="text-xs text-stone-500">{orders.length} {orders.length === 1 ? "order" : "orders"}</span>} />
      <OrdersClient orders={orders} />
    </>
  );
}
