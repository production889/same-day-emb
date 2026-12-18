/** What an assistant may do, granted by the owner when connecting it. */
export const SCOPES = {
  "customers:read": "Search and read customers",
  "customers:write": "Add customers",
  "invoices:read": "List and read invoices",
  "invoices:write": "Create and edit draft invoices (never sends)",
  "invoices:send": "Ask to send an invoice. Each send still needs a code texted to you",
} as const;

export type Scope = keyof typeof SCOPES;
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[];

export const isScope = (value: string): value is Scope => value in SCOPES;

/** Reads a space-separated scope list, keeping only known scopes, in a fixed order. */
export function parseScopes(text: string | null | undefined): Scope[] {
  const asked = new Set((text ?? "").split(/\s+/).filter(Boolean));
  return ALL_SCOPES.filter((scope) => asked.has(scope));
}
