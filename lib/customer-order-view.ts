import type { OrderStatus } from "@/generated/prisma/client";

export type CustomerOrderView = {
  id: string;
  number: string;
  placedAt: string;
  status: OrderStatus;
  paymentStatus: string;
  currency: string;
  subtotal: number;
  shippingFee: number;
  tax: number;
  total: number;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  shipping: {
    name: string;
    phone: string;
    country: string;
    state: string | null;
    city: string;
    postalCode: string;
    addressLine1: string;
    addressLine2: string | null;
  };
  items: {
    id: string;
    productId: string | null;
    slug: string;
    name: string;
    imageSrc: string;
    sku: string | null;
    variant: string;
    selectedOptions: unknown;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[];
};

export function toCustomerOrderView(order: {
  id: string; orderNumber: string; createdAt: Date; status: OrderStatus; paymentStatus: string; currency: string;
  itemsSubtotal: { toNumber(): number }; shippingAmount: { toNumber(): number }; taxAmount: { toNumber(): number }; total: { toNumber(): number };
  contactName: string; contactEmail: string; contactPhone: string; shippingName: string; shippingPhone: string; shippingCountry: string;
  shippingState: string | null; shippingCity: string; shippingPostalCode: string; shippingAddressLine1: string; shippingAddressLine2: string | null;
  items: { id: string; productId: string | null; productSlug: string; productTitle: string; productImageUrl: string | null; sku: string | null; variantName: string; selectedOptions: unknown; quantity: number; unitPrice: { toNumber(): number }; lineTotal: { toNumber(): number } }[];
}): CustomerOrderView {
  return {
    id: order.id, number: order.orderNumber, placedAt: order.createdAt.toISOString(), status: order.status,
    paymentStatus: order.paymentStatus, currency: order.currency.trim(), subtotal: order.itemsSubtotal.toNumber(),
    shippingFee: order.shippingAmount.toNumber(), tax: order.taxAmount.toNumber(), total: order.total.toNumber(),
    contactName: order.contactName, contactEmail: order.contactEmail, contactPhone: order.contactPhone,
    shipping: { name: order.shippingName, phone: order.shippingPhone, country: order.shippingCountry, state: order.shippingState, city: order.shippingCity, postalCode: order.shippingPostalCode, addressLine1: order.shippingAddressLine1, addressLine2: order.shippingAddressLine2 },
    items: order.items.map((item) => ({
      id: item.id, productId: item.productId, slug: item.productSlug, name: item.productTitle,
      imageSrc: item.productImageUrl ?? "/images/product-placeholder.svg", sku: item.sku, variant: item.variantName,
      selectedOptions: item.selectedOptions, quantity: item.quantity, unitPrice: item.unitPrice.toNumber(), lineTotal: item.lineTotal.toNumber(),
    })),
  };
}
