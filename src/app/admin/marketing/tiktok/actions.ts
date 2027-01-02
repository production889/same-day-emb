"use server";

import { randomBytes } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { requireOwner } from "@/server/auth";
import { disconnectTikTok, tiktokApp, tiktokSignInUrl } from "@/server/tiktok-connection";

import { PAGE, STATE_COOKIE, stateCookie } from "./state";

/** Sends the owner to TikTok to sign in and agree. Nothing is connected until they come back (return/route.ts). */
export async function connectAction(): Promise<void> {
  await requireOwner();
  const app = tiktokApp();
  if (app === null) redirect(PAGE);
  const state = randomBytes(32).toString("base64url");
  (await cookies()).set(STATE_COOKIE, state, stateCookie(10 * 60));
  redirect(tiktokSignInUrl(app, state));
}

export async function disconnectAction(formData: FormData): Promise<void> {
  await requireOwner();
  if (formData.get("confirm") !== "yes") redirect(PAGE);
  redirect(`${PAGE}?notice=${(await disconnectTikTok()) ? "disconnected" : "disconnected-here"}`);
}
