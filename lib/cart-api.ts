import { NextResponse } from "next/server";
import { Prisma } from "@/generated/prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { canUseRegisteredCustomerCart } from "@/lib/cart-policy";
import { CartServiceError } from "@/lib/customer-cart";

const privateHeaders = { "Cache-Control": "private, no-store" };

export function cartJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: privateHeaders });
}

export async function requireCustomerCartAccess(request: Request) {
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session) {
    return { ok: false, response: cartJson({ error: "Sign in to use your account cart.", code: "UNAUTHENTICATED" }, 401) } as const;
  }

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: {
      isActive: true,
      customerProfile: { select: { status: true } },
      roles: { select: { role: { select: { scope: true } } } },
    },
  });
  if (!user) {
    return { ok: false, response: cartJson({ error: "Sign in to use your account cart.", code: "UNAUTHENTICATED" }, 401) } as const;
  }
  if (!user.isActive) {
    return { ok: false, response: cartJson({ error: "This account is inactive.", code: "ACCOUNT_INACTIVE" }, 403) } as const;
  }

  const scopes = user.roles.map(({ role }) => role.scope);
  if (!scopes.includes("CUSTOMER") || scopes.includes("ADMIN")) {
    return { ok: false, response: cartJson({ error: "An active customer account is required to use a registered cart.", code: "CUSTOMER_ACCESS_REQUIRED" }, 403) } as const;
  }
  if (!user.customerProfile) {
    await prisma.customerProfile.upsert({ where: { userId: session.user.id }, update: {}, create: { userId: session.user.id } });
    user.customerProfile = { status: "ACTIVE" };
  }
  if (user.customerProfile?.status === "BLOCKED") {
    return { ok: false, response: cartJson({ error: "This customer account is blocked. Contact support for assistance.", code: "CUSTOMER_BLOCKED" }, 403) } as const;
  }
  if (user.customerProfile?.status === "DELETED") {
    return { ok: false, response: cartJson({ error: "This customer account has been permanently deleted.", code: "ACCOUNT_DELETED" }, 403) } as const;
  }

  if (!canUseRegisteredCustomerCart({ isActive: user.isActive, scopes, customerStatus: user.customerProfile?.status })) {
    return { ok: false, response: cartJson({ error: "An active customer account is required to use a registered cart.", code: "CUSTOMER_ACCESS_REQUIRED" }, 403) } as const;
  }
  return { ok: true, userId: session.user.id } as const;
}

export function withCartApiErrors<TArgs extends unknown[]>(handler: (...args: TArgs) => Promise<Response>) {
  return async (...args: TArgs): Promise<Response> => {
    try {
      const response = await handler(...args);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    } catch (error) {
      if (error instanceof CartServiceError) {
        return cartJson({ error: error.message, code: error.code }, error.status);
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2021" || error.code === "P2022") {
          console.error("Customer cart storage is not available yet", error.code);
          return cartJson({ error: "Cart storage is not ready. Please try again later.", code: "CART_STORAGE_UNAVAILABLE" }, 503);
        }
        if (error.code === "P2034" || error.code === "P2002") {
          return cartJson({ error: "The cart changed while saving. Refresh and try again.", code: "CART_CONFLICT" }, 409);
        }
      }
      console.error("Customer cart request failed", error);
      return cartJson({ error: "Could not complete the cart request.", code: "CART_REQUEST_FAILED" }, 500);
    }
  };
}
