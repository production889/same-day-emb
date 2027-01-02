import "server-only";

import { DEFAULT_BACK_OFFICE_VIEW, parseBackOfficeView, type BackOfficeView } from "@/domain/back-office-view";

import type { CurrentUser } from "./auth";
import { pool } from "./db";
import { personKey } from "./team-notes";

/**
 * Each person's chosen back office look (table view_preferences). It holds a view name only: it cannot open a
 * page, change a count or reach anyone else's choice. Keeping the default stores nothing.
 */

/** The person's view. Never throws: if it cannot be read, the default view is shown. */
export async function savedBackOfficeView(user: CurrentUser): Promise<BackOfficeView> {
  try {
    const result = await (await pool()).query<{ view: string }>("SELECT view FROM view_preferences WHERE person = $1", [personKey(user)]);
    return parseBackOfficeView(result.rows[0]?.view);
  } catch (error) {
    console.error("back office view could not be read:", error instanceof Error ? error.name : "unknown error");
    return DEFAULT_BACK_OFFICE_VIEW;
  }
}

/** Stores the person's view; the default removes their row. */
export async function saveBackOfficeView(user: CurrentUser, view: BackOfficeView): Promise<void> {
  const database = await pool();
  if (view === DEFAULT_BACK_OFFICE_VIEW) {
    await database.query("DELETE FROM view_preferences WHERE person = $1", [personKey(user)]);
    return;
  }
  await database.query(
    `INSERT INTO view_preferences (person, view, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (person) DO UPDATE SET view = EXCLUDED.view, updated_at = now()`,
    [personKey(user), view],
  );
}
