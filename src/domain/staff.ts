/** Who works in the back office, and what each role may open. */

export type Role = "owner" | "front-office" | "production" | "digitizer";
/** Roles the owner can give. The owner signs in with ADMIN_PASSWORD and isn't in the staff table. */
export const STAFF_ROLES = ["front-office", "production", "digitizer"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = { owner: "Owner", "front-office": "Front office", production: "Production", digitizer: "Digitizer" };
export const ROLE_HELP: Record<StaffRole, string> = {
  "front-office": "Quotes, invoices, customers, texts and blanks. Not API spend, conversation review or staff.",
  production: "Only the conversations they are tagged in, without prices. They can reply to the customer. No quotes, invoices or customer list.",
  digitizer: "For outside digitizers. Only the digitizing orders sent to them: artwork, size, notes and their own files. Nothing else.",
};

/** The owner or the front office. Name the roles that may do something, so a new role starts with no access. */
export const isOfficeRole = (role: Role): boolean => role === "owner" || role === "front-office";

export const MIN_STAFF_PASSWORD = 10;
export const MAX_STAFF_PASSWORD = 200;

/** Where each role lands after signing in, and is sent back to from a page it can't open. */
export const homeFor = (role: Role): string => (isOfficeRole(role) ? "/admin" : role === "digitizer" ? "/admin/digitizing" : "/admin/inbox");

/** Where each role lands right after signing in: the office starts on Today. */
export const landingFor = (role: Role): string => (isOfficeRole(role) ? "/admin/today" : homeFor(role));

/** "Ana@Shop.com " to "ana@shop.com". Null when it can't be an email address. */
export function staffEmail(typed: string): string | null {
  const email = typed.trim().toLowerCase();
  return email.length <= 200 && /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(email) ? email : null;
}

/** " Jenny.P " to "jenny.p". Null when it can't be a username. "owner" is kept for the owner. */
export function staffUsername(typed: string): string | null {
  const username = typed.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{1,29}$/.test(username) && username !== "owner" ? username : null;
}
