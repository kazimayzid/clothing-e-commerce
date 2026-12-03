import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { canAddVariantQuantity } from "@/lib/product-validation";
import { getVariantUnitPrice } from "@/lib/product-selection";
import { auth } from "@/lib/auth";

const cartValidationSchema = z.object({
  productId: z.string().min(1).max(30),
  variantId: z.string().uuid().optional(),
  quantity: z.number().int().min(1).max(100),
});

export async function POST(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session) {
    const blockedCustomer = await prisma.user.findFirst({
      where: {
        id: session.user.id,
        roles: { some: { role: { scope: "CUSTOMER" } }, none: { role: { scope: "ADMIN" } } },
        customerProfile: { is: { status: { in: ["BLOCKED", "DELETED"] } } },
      },
      select: { id: true },
    });
    if (blockedCustomer) return NextResponse.json({ error: "This customer account is blocked. Contact support for assistance." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const parsed = cartValidationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Product option or quantity is invalid." }, { status: 400 });
  const { productId, variantId, quantity } = parsed.data;
  const variant = await prisma.productVariant.findFirst({
    where: {
      ...(variantId ? { id: variantId } : { stockQuantity: { gte: quantity } }),
      productId,
      isActive: true,
      product: { status: "PUBLISHED", archivedAt: null },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      sku: true,
      size: true,
      colorName: true,
      stockQuantity: true,
      priceOverride: true,
      images: {
        where: { deletedAt: null },
        orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
        take: 1,
        select: { secureUrl: true },
      },
      product: {
        select: {
          id: true,
          title: true,
          slug: true,
          price: true,
          currency: true,
          images: {
            where: { deletedAt: null, variantId: null },
            orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
            take: 1,
            select: { secureUrl: true },
          },
        },
      },
    },
  });
  if (!variant) return NextResponse.json({ error: "This product option is unavailable." }, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (!canAddVariantQuantity(true, variant.stockQuantity, quantity)) {
    return NextResponse.json({ error: `Only ${variant.stockQuantity} item${variant.stockQuantity === 1 ? "" : "s"} available for this option.` }, { status: 409, headers: { "Cache-Control": "no-store" } });
  }
  const selectedOptions = {
    ...(variant.colorName ? { color: variant.colorName } : {}),
    ...(variant.size ? { size: variant.size } : {}),
  };
  const optionLabel = [variant.colorName, variant.size].filter(Boolean).join(" / ") || variant.id;
  return NextResponse.json({
    item: {
      productId: variant.product.id,
      productTitle: variant.product.title,
      productSlug: variant.product.slug,
      variantId: variant.id,
      sku: variant.sku,
      selectedOptions,
      variant: optionLabel,
      price: getVariantUnitPrice(variant.product.price.toFixed(2), variant.priceOverride?.toFixed(2) ?? null),
      currency: variant.product.currency.trim(),
      stockQuantity: variant.stockQuantity,
      imageSrc: variant.images[0]?.secureUrl ?? variant.product.images[0]?.secureUrl ?? null,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}
