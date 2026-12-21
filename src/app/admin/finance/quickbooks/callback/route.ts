import { timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { requireOwner } from "@/server/auth";
import { QuickBooksError, completeQuickBooksConnection } from "@/server/quickbooks";

import { STATE_COOKIE, STATE_COOKIE_PATH } from "../state";

const sameText = (a: string, b: string) => {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Where Intuit sends the browser back after Connect. */
export async function GET(request: NextRequest): Promise<never> {
  const user = await requireOwner();
  const jar = await cookies();
  const expected = jar.get(STATE_COOKIE)?.value ?? "";
  jar.set(STATE_COOKIE, "", { httpOnly: true, sameSite: "lax", path: STATE_COOKIE_PATH, maxAge: 0 });

  const params = request.nextUrl.searchParams;
  const state = params.get("state") ?? "";
  const code = params.get("code") ?? "";
  const realmId = params.get("realmId") ?? "";
  if (params.get("error")) redirect("/admin/finance?quickbooks=declined");
  if (!expected || !sameText(state, expected) || !code || !/^\d{1,30}$/.test(realmId)) redirect("/admin/finance?quickbooks=failed");

  let ok = true;
  try {
    await completeQuickBooksConnection(code, realmId, user.name);
  } catch (error) {
    if (!(error instanceof QuickBooksError)) throw error;
    ok = false;
  }
  redirect(ok ? "/admin/finance?quickbooks=connected" : "/admin/finance?quickbooks=failed");
}
