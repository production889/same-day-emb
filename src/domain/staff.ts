/** Who works in the back office, and what each role may open. */

export type Role = "owner" | "co-owner" | "front-office" | "production";
/** Roles the owner can give. The owner signs in with ADMIN_PASSWORD and isn't in the staff table. */
export const STAFF_ROLES = ["co-owner", "front-office", "production"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = { owner: "Owner", "co-owner": "Co-owner", "front-office": "Front office", production: "Production" };
export const ROLE_HELP: Record<StaffRole, string> = {
  "co-owner": "Everything you can open: quotes, invoices, finance, API spend, conversation review and staff logins.",
  "front-office": "Quotes, invoices, customers, texts and blanks. Not API spend, conversation review or staff.",
  production: "Only the conversations they are tagged in, without prices. They can reply to the customer. No quotes, invoices or customer list.",
};

export const MIN_STAFF_PASSWORD = 10;
export const MAX_STAFF_PASSWORD = 200;

/** The owner, and anyone the owner made a co-owner, can open everything in the back office. */
export const hasOwnerAccess = (role: Role): boolean => role === "owner" || role === "co-owner";

/** Where each role lands after signing in, and is sent back to from a page it can't open. */
export const homeFor = (role: Role): string => (role === "production" ? "/admin/inbox" : "/admin");

/** " Jenny.P " to "jenny.p". Null when it can't be a username. "owner" is kept for the owner. */
export function staffUsername(typed: string): string | null {
  const username = typed.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9._-]{1,29}$/.test(username) && username !== "owner" ? username : null;
}
