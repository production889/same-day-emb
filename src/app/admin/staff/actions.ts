"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { MAX_STAFF_PASSWORD, MIN_STAFF_PASSWORD, STAFF_ROLES, landingFor, staffEmail, staffUsername } from "@/domain/staff";
import { requireOwner, signInStaff } from "@/server/auth";
import { LIMITS, isLimited } from "@/server/rate-limit";
import { siteUrl } from "@/server/site-url";
import { addStaff, choosePassword, newSetupToken, setStaffActive, setStaffEmail, setStaffRole } from "@/server/staff-db";

const welcomeUrl = (token: string) => `${siteUrl()}/admin/welcome/${token}`;
const idFrom = (formData: FormData) => z.uuid().safeParse(formData.get("id"));

export interface StaffLinkState {
  error: string | null;
  /** Shown once. Only its hash is stored, so it can't be shown again. */
  link: { name: string; url: string } | null;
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
  return { error: null, link: { name, url: welcomeUrl(token) } };
}

export async function newLinkAction(_previous: StaffLinkState, formData: FormData): Promise<StaffLinkState> {
  await requireOwner();
  const id = idFrom(formData);
  const created = id.success ? await newSetupToken(id.data) : null;
  return created ? { error: null, link: { name: created.name, url: welcomeUrl(created.token) } } : { error: "That login is turned off.", link: null };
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
