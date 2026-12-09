import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

/**
 * Owner sign-in for the back office: one password from ADMIN_PASSWORD and a
 * signed, expiring cookie. Enough for a single owner. Replace with real
 * accounts before staff or partners need access.
 *
 * Every admin page, action and route calls requireAdmin() itself. The proxy
 * is not an authorization layer.
 */

const COOKIE_NAME = "sde_admin";
/** With "Remember me" (the default) a sign-in lasts 30 days on that browser; without it, 7. */
const REMEMBERED_DAYS = 30;
const SESSION_DAYS = 7;
const MIN_PASSWORD_LENGTH = 12;
export const ADMIN_SIGN_IN_PATH = "/admin/sign-in";

function adminPassword(): string | null {
  const password = process.env.ADMIN_PASSWORD ?? "";
  return password.length >= MIN_PASSWORD_LENGTH ? password : null;
}

export function isAdminConfigured(): boolean {
  return adminPassword() !== null;
}

function sessionSecret(password: string): Buffer {
  const secret = process.env.ADMIN_SESSION_SECRET;
  // Without a separate secret, derive one from the password: changing the password signs everyone out.
  return createHmac("sha256", secret && secret.length >= 32 ? secret : password).update("sde-admin-session-v1").digest();
}

function sign(expiresAt: number, password: string): string {
  return createHmac("sha256", sessionSecret(password)).update(String(expiresAt)).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  // Compare fixed-length digests so the comparison time does not leak the length or content.
  return timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());
}

export function isCorrectPassword(attempt: string): boolean {
  const password = adminPassword();
  return password !== null && safeEqual(attempt, password);
}

export async function startAdminSession(remember = false): Promise<void> {
  const password = adminPassword();
  if (password === null) throw new Error("ADMIN_PASSWORD is not set");
  const days = remember ? REMEMBERED_DAYS : SESSION_DAYS;
  const expiresAt = Date.now() + days * 86_400_000;
  (await cookies()).set(COOKIE_NAME, `${expiresAt}.${sign(expiresAt, password)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/admin",
    maxAge: days * 86_400,
  });
}

export async function endAdminSession(): Promise<void> {
  (await cookies()).set(COOKIE_NAME, "", { httpOnly: true, sameSite: "lax", path: "/admin", maxAge: 0 });
}

export async function isAdmin(): Promise<boolean> {
  const password = adminPassword();
  if (password === null) return false;
  const value = (await cookies()).get(COOKIE_NAME)?.value ?? "";
  const [expiresText, signature] = value.split(".");
  const expiresAt = Number(expiresText);
  if (!signature || !Number.isSafeInteger(expiresAt) || expiresAt < Date.now()) return false;
  return safeEqual(signature, sign(expiresAt, password));
}

/** Call at the top of every admin page, action and route. */
export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect(ADMIN_SIGN_IN_PATH);
}
