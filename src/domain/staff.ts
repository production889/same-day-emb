/** Who works in the back office, and what each role may open. */

export type Role = "owner" | "integrator" | "front-office" | "production" | "digitizer" | "marketing";
/** Roles the owner can give. The owner signs in with ADMIN_PASSWORD and isn't in the staff table. */
export const STAFF_ROLES = ["integrator", "front-office", "production", "digitizer", "marketing"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = { owner: "Owner", integrator: "Integrator", "front-office": "Front office", production: "Production", digitizer: "Digitizer", marketing: "Marketing" };
export const ROLE_HELP: Record<StaffRole, string> = {
  integrator: "Runs the business day to day (EOS). Everything the front office has, plus the EOS tools: Scorecard, Rocks, Issues, To-dos, Level 10 meeting, V/TO and Accountability Chart. Not API spend, conversation review or staff.",
  "front-office": "Quotes, invoices, customers, texts and blanks. Not API spend, conversation review or staff.",
  production: "Only the conversations they are tagged in, without prices. They can reply to the customer. No quotes, invoices or customer list.",
  digitizer: "For outside digitizers. Only the digitizing orders sent to them: artwork, size, notes and their own files. Nothing else.",
  marketing: "Only the Marketing page: the videos in production and their statuses. No quotes, invoices, customers or texts.",
};

/** The owner or the front office. Name the roles that may do something, so a new role starts with no access. */
export const isOfficeRole = (role: Role): boolean => role === "owner" || role === "integrator" || role === "front-office";

/** The leadership team that runs EOS: the owner (Visionary) and the Integrator. */
export const isLeadershipRole = (role: Role): boolean => role === "owner" || role === "integrator";

/** Anyone who works on jobs in the shop. Digitizers and marketing are not among them. */
export const isShopRole = (role: Role): boolean => isOfficeRole(role) || role === "production";

export const MIN_STAFF_PASSWORD = 10;
export const MAX_STAFF_PASSWORD = 200;

const HOMES: Record<Role, string> = { owner: "/admin", integrator: "/admin", "front-office": "/admin", production: "/admin/inbox", digitizer: "/admin/digitizing", marketing: "/admin/marketing" };

/** Where each role lands after signing in, and is sent back to from a page it can't open. */
export const homeFor = (role: Role): string => HOMES[role];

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
