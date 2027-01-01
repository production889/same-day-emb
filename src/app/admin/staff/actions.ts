"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { MAX_STAFF_PASSWORD, MIN_STAFF_PASSWORD, STAFF_ROLES, landingFor, staffEmail, staffUsername } from "@/domain/staff";
import { requireOwner, signInStaff } from "@/server/auth";
import { sendStaffLinkEmail } from "@/server/notify";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { siteUrl } from "@/server/site-url";
import { addStaff, choosePassword, newSetupToken, setStaffActive, setStaffEmail, setStaffRole, staffForSetupToken } from "@/server/staff-db";

const welcomeUrl = (token: string) => `${siteUrl()}/admin/welcome/${token}`;
const idFrom = (formData: FormData) => z.uuid().safeParse(formData.get("id"));

export interface StaffLinkState {
  error: string | null;
  /** Shown once. Only its hash is stored, so it can't be shown again. */
  link: { name: string; url: string; token: string; email: string | null } | null;
}

export async function addStaffAction(_previous: StaffLinkState, formData: FormData): Promise<StaffLinkState> {
  await requireOwner();
  const name = (formData.get("name") ?? "").toString().replace(/\s+/g, " ").trim().slice(0, 60);
  const username = staffUsername((formData.get("username") ?? "").toString());
  const role = z.enum(STAFF_ROLES).safeParse(formData.get("role"));
  if (name === "") return { error: "Add their name.", link: null };
  if (username === null) return { error: "Pick a username of 2 to 30 letters and numbers, like jenny.", link: null };
  if (!role.success) return { error: "Pick what they can open.", link: null };
  const typedEmail = (formData.get("email") ?? "").toString().trim();
  const email = staffEmail(typedEmail);
  if (typedEmail !== "" && email === null) return { error: "That email address doesn't look right.", link: null };
  if (role.data === "digitizer" && email === null) return { error: "Add the digitizer's email. New work is sent there.", link: null };
  const token = await addStaff({ name, username, role: role.data, email });
  if (token === null) return { error: `The username "${username}" is taken.`, link: null };
  return { error: null, link: { name, url: welcomeUrl(token), token, email } };
}

export async function newLinkAction(_previous: StaffLinkState, formData: FormData): Promise<StaffLinkState> {
  await requireOwner();
  const id = idFrom(formData);
  const created = id.success ? await newSetupToken(id.data) : null;
  return created ? { error: null, link: { ...created, url: welcomeUrl(created.token) } } : { error: "That login is turned off.", link: null };
}

export interface EmailLinkState {
  error: string | null;
  sentTo: string | null;
}

/** Emails a link that was just made. The name, username and address of the page come from here, never from the form. */
export async function emailLinkAction(_previous: EmailLinkState, formData: FormData): Promise<EmailLinkState> {
  await requireOwner();
  const to = staffEmail((formData.get("to") ?? "").toString());
  if (to === null) return { error: "That email address doesn't look right.", sentTo: null };
  const token = (formData.get("token") ?? "").toString();
  const person = /^[\w-]{20,100}$/.test(token) ? await staffForSetupToken(token) : null;
  if (person === null) return { error: "This link no longer works. Reload the page and make a new one.", sentTo: null };
  const sent = await sendStaffLinkEmail({ to, ...person, url: welcomeUrl(token) }).catch((error: unknown) => {
    console.error("staff link email failed", error instanceof Error ? error.name : "unknown error");
    return false;
  });
  return sent ? { error: null, sentTo: to } : { error: "The email didn't send. Copy the link and send it yourself.", sentTo: null };
}

export async function setRoleAction(formData: FormData): Promise<void> {
  await requireOwner();
  const id = idFrom(formData);
  const role = z.enum(STAFF_ROLES).safeParse(formData.get("role"));
  if (id.success && role.success) await setStaffRole(id.data, role.data);
  redirect("/admin/staff?notice=saved");
}

/** Where a digitizer is told about new work. Empty clears it. */
export async function setEmailAction(formData: FormData): Promise<void> {
  await requireOwner();
  const id = idFrom(formData);
  const typed = (formData.get("email") ?? "").toString().trim();
  const email = staffEmail(typed);
  if (typed !== "" && email === null) redirect("/admin/staff?notice=bad-email");
  if (id.success) await setStaffEmail(id.data, email);
  redirect("/admin/staff?notice=email");
}

export async function setActiveAction(formData: FormData): Promise<void> {
  await requireOwner();
  const id = idFrom(formData);
  const active = formData.get("active") === "yes";
  if (id.success) await setStaffActive(id.data, active);
  redirect(`/admin/staff?notice=${active ? "on" : "off"}`);
}

/** Open by design: whoever holds the private link chooses the password, once. */
export async function choosePasswordAction(formData: FormData): Promise<void> {
  const token = (formData.get("token") ?? "").toString();
  if (!/^[\w-]{20,100}$/.test(token)) redirect("/admin/sign-in");
  const back = `/admin/welcome/${token}`;
  if (await isLimited(LIMITS.staffSignIn, await headers())) redirect(`${back}?error=limited`);
  const password = (formData.get("password") ?? "").toString();
  if (password.length < MIN_STAFF_PASSWORD || password.length > MAX_STAFF_PASSWORD) redirect(`${back}?error=short`);
  if (password !== (formData.get("again") ?? "").toString()) redirect(`${back}?error=different`);
  const person = await choosePassword(token, password);
  if (person === null) redirect(back);
  await signInStaff(person.id);
  redirect(landingFor(person.role));
}
