import "server-only";

import { MAX_SAVED_SECTIONS } from "@/domain/nav-order";

import type { CurrentUser } from "./auth";
import { pool } from "./db";
import { personKey } from "./team-notes";

/**
 * Each person's saved sidebar order (table nav_preferences). It holds section names only: it cannot add an
 * item, change a badge or open a page. The sidebar checks every name against the person's own items.
 */

/** The saved order, or null when the person keeps the default. Never throws: the sidebar falls back to the default. */
export async function savedNavOrder(user: CurrentUser): Promise<string[] | null> {
  try {
    const result = await (await pool()).query<{ sections: unknown }>("SELECT sections FROM nav_preferences WHERE person = $1", [personKey(user)]);
    const sections = result.rows[0]?.sections;
    return Array.isArray(sections) ? sections.filter((section): section is string => typeof section === "string") : null;
  } catch (error) {
    console.error("sidebar order could not be read:", error instanceof Error ? error.name : "unknown error");
    return null;
  }
}

/** Stores the person's order. The caller has already kept only their own sections. */
export async function saveNavOrder(user: CurrentUser, sections: readonly string[]): Promise<void> {
  await (await pool()).query(
    `INSERT INTO nav_preferences (person, sections, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (person) DO UPDATE SET sections = EXCLUDED.sections, updated_at = now()`,
    [personKey(user), JSON.stringify(sections.slice(0, MAX_SAVED_SECTIONS))],
  );
}

/** Back to the default order for this person. */
export async function clearNavOrder(user: CurrentUser): Promise<void> {
  await (await pool()).query("DELETE FROM nav_preferences WHERE person = $1", [personKey(user)]);
}
