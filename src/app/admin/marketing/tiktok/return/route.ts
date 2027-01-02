import { createHash, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { readReturn, type TikTokNotice } from "@/domain/tiktok";
import { requireOwner } from "@/server/auth";
import { TikTokError, connectTikTok, tiktokApp } from "@/server/tiktok-connection";

import { PAGE, stateCookie, stateCookieName } from "../state";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const digest = (value: string) => createHash("sha256").update(value).digest();

async function finish(params: URLSearchParams): Promise<TikTokNotice> {
  const jar = await cookies();
  const state = params.get("state") ?? "";
  const expected = jar.get(stateCookieName(state))?.value ?? "";
  // Without this, a link could make the owner's browser connect someone else's TikTok account.
  if (expected === "" || !timingSafeEqual(digest(expected), digest(state))) return "mismatch";
  // Works once, whatever happens next. A return that matches nothing leaves other sign-ins alone.
  jar.set(stateCookieName(state), "", stateCookie(0));
  const answer = readReturn(params);
  if ("notice" in answer) return answer.notice;
  const app = tiktokApp();
  if (app === null) return "failed";
  try {
    await connectTikTok(app, answer.code);
    return "connected";
  } catch (error) {
    if (error instanceof TikTokError) return error.problem === "expired" || error.problem === "app" ? "refused" : "failed";
    console.error("TikTok's connection could not be saved");
    return "failed";
  }
}

/** Where TikTok sends the owner back. Redirects at once, so the one-time code doesn't stay in the address bar. */
export async function GET(request: NextRequest): Promise<Response> {
  await requireOwner();
  redirect(`${PAGE}?notice=${await finish(request.nextUrl.searchParams)}`);
}
