import AddressBookClient from "@/components/account/AddressBookClient";
import { requireCustomer } from "@/lib/dal";
import { listCustomerAddresses } from "@/lib/customer-addresses";

export default async function AddressesPage() {
  const session = await requireCustomer();
  const addresses = await listCustomerAddresses(session.user.id);
  return <AddressBookClient addresses={addresses.map((address) => ({ ...address, createdAt: address.createdAt.toISOString(), updatedAt: address.updatedAt.toISOString() }))} />;
}
