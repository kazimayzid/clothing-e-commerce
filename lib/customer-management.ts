import "server-only";

import { Prisma } from "@/generated/prisma/client";
import { NextResponse } from "next/server";

export const customerOnlyWhere = {
  roles: {
    some: { role: { scope: "CUSTOMER" } },
    none: { role: { scope: "ADMIN" } },
  },
} satisfies Prisma.UserWhereInput;

export function customerStatusWhere(status: "ACTIVE" | "BLOCKED" | "DELETED" | "ALL") {
  if (status === "ALL") return {} satisfies Prisma.UserWhereInput;
  if (status === "BLOCKED") {
    return { customerProfile: { is: { status: "BLOCKED" } } } satisfies Prisma.UserWhereInput;
  }
  if (status === "DELETED") {
    return { customerProfile: { is: { status: "DELETED" } } } satisfies Prisma.UserWhereInput;
  }
  return {
    OR: [
      { customerProfile: { is: { status: "ACTIVE" } } },
      { customerProfile: { is: null } },
    ],
  } satisfies Prisma.UserWhereInput;
}

export function withCustomerApiErrors<TArgs extends unknown[]>(handler: (...args: TArgs) => Promise<Response | undefined>) {
  return async (...args: TArgs) => {
    try {
      const response = await handler(...args);
      if (!response) return NextResponse.json(
        { error: "The customer management request could not be completed." },
        { status: 500, headers: { "Cache-Control": "private, no-store" } },
      );
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    } catch (error) {
      console.error("Admin customer API request failed", error);
      return NextResponse.json(
        { error: "The customer management request could not be completed." },
        { status: 500, headers: { "Cache-Control": "private, no-store" } },
      );
    }
  };
}
