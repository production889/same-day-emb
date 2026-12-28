import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";

import { EOS_TOOLS, type EosTool } from "@/domain/eos";
import { homeFor, isLeadershipRole, isOfficeRole, isShopRole, type Role, type StaffRole } from "@/domain/staff";

import { eosToolsForStaff } from "./eos-access-db";
import { STAFF_SESSION_DAYS, endStaffSession, staffForSession, startStaffSession } from "./staff-db";

/**
 * Back office sign-in.
 *
 * The owner signs in with ADMIN_PASSWORD and gets a signed, expiring cookie. Staff sign in with their own
 * username and password (staff-db.ts) and get a random session token, checked in the database each time.
 *
 * Every admin page, action and route calls one of the checks below itself. The proxy is not an
 * authorization layer. `requireAdmin` and `isAdmin` mean the owner or the front office: production staff
 * are kept out of everything unless a page asks for `requireStaff`. Digitizers work outside the shop and are
 * kept out of everything except the digitizing pages, which ask for `requireDigitizing`. Marketing opens only
 * the marketing pages, which ask for `requireMarketing`. The EOS pages ask for `requireLeadership`: the owner and
 * the Integrator.
 */

export interface CurrentUser {
  role: Role;
  name: string;
  /** Null for the owner, who is not in the staff table. */
  staffId: string | null;
}

const COOKIE_NAME = "sde_admin";
/** Marks a staff session in the cookie. An owner session starts with digits. */
const STAFF_PREFIX = "staff.";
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

export async function startAdminSession(): Promise<void> {
  const password = adminPassword();
  if (password === null) throw new Error("ADMIN_PASSWORD is not set");
  const expiresAt = Date.now() + SESSION_DAYS * 86_400_000;
  await setCookie(`${expiresAt}.${sign(expiresAt, password)}`, SESSION_DAYS);
}

async function setCookie(value: string, days: number): Promise<void> {
  (await cookies()).set(COOKIE_NAME, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/admin",
    maxAge: days * 86_400,
  });
}

export async function signInStaff(staffId: string): Promise<void> {
  await setCookie(`${STAFF_PREFIX}${await startStaffSession(staffId)}`, STAFF_SESSION_DAYS);
}

export async function endAdminSession(): Promise<void> {
  const value = (await cookies()).get(COOKIE_NAME)?.value ?? "";
  if (value.startsWith(STAFF_PREFIX)) await endStaffSession(value.slice(STAFF_PREFIX.length));
  (await cookies()).set(COOKIE_NAME, "", { httpOnly: true, sameSite: "lax", path: "/admin", maxAge: 0 });
}

function isOwnerCookie(value: string): boolean {
  const password = adminPassword();
  if (password === null) return false;
  const [expiresText, signature] = value.split(".");
  const expiresAt = Number(expiresText);
  if (!signature || !Number.isSafeInteger(expiresAt) || expiresAt < Date.now()) return false;
  return safeEqual(signature, sign(expiresAt, password));
}

/** Who is signed in, or null. Looked up once per request. */
export const currentUser = cache(async (): Promise<CurrentUser | null> => {
  const value = (await cookies()).get(COOKIE_NAME)?.value ?? "";
  if (value.startsWith(STAFF_PREFIX)) {
    const person = await staffForSession(value.slice(STAFF_PREFIX.length));
    return person ? { role: person.role satisfies StaffRole, name: person.name, staffId: person.id } : null;
  }
  return isOwnerCookie(value) ? { role: "owner", name: "Owner", staffId: null } : null;
});

/** For routes: true for the owner and the front office. */
export async function isAdmin(): Promise<boolean> {
  const user = await currentUser();
  return user !== null && isOfficeRole(user.role);
}

async function requireSignedIn(): Promise<CurrentUser> {
  const user = await currentUser();
  if (user === null) redirect(ADMIN_SIGN_IN_PATH);
  return user;
}

/** Anyone who works in the shop. Only for pages and actions that limit what production staff see themselves. */
export async function requireStaff(): Promise<CurrentUser> {
  const user = await requireSignedIn();
  if (!isShopRole(user.role)) redirect(homeFor(user.role));
  return user;
}

/** The office or marketing. Nothing about customers, quotes or prices belongs on these pages. */
export async function requireMarketing(): Promise<CurrentUser> {
  const user = await requireSignedIn();
  if (!isOfficeRole(user.role) && user.role !== "marketing") redirect(homeFor(user.role));
  return user;
}

/** The office, or a digitizer. The page must limit a digitizer to the orders sent to them. */
export async function requireDigitizing(): Promise<CurrentUser> {
  const user = await requireSignedIn();
  if (!isOfficeRole(user.role) && user.role !== "digitizer") redirect(homeFor(user.role));
  return user;
}

/** The owner or the front office. Anyone else is sent to their own page. */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireStaff();
  if (!isOfficeRole(user.role)) redirect(homeFor(user.role));
  return user;
}

/** The owner or the Integrator: the leadership team that runs EOS. */
export async function requireLeadership(): Promise<CurrentUser> {
  const user = await requireStaff();
  if (!isLeadershipRole(user.role)) redirect(homeFor(user.role));
  return user;
}

/** The EOS tools this person may open: every one for the owner, the ones the owner chose for an Integrator, none for anyone else. */
export const eosToolsFor = cache(async (user: CurrentUser): Promise<EosTool[]> => {
  if (user.role === "owner") return [...EOS_TOOLS];
  if (user.role === "integrator" && user.staffId !== null) return eosToolsForStaff(user.staffId);
  return [];
});

/** The owner, or an Integrator the owner gave this EOS tool. Anyone else on the leadership team goes back to the EOS overview. */
export async function requireEosTool(tool: EosTool): Promise<CurrentUser> {
  const user = await requireLeadership();
  if (!(await eosToolsFor(user)).includes(tool)) redirect("/admin/eos");
  return user;
}

export async function requireOwner(): Promise<CurrentUser> {
  const user = await requireStaff();
  if (user.role !== "owner") redirect(homeFor(user.role));
  return user;
}
