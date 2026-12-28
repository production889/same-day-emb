import "server-only";

import { DEFAULT_INTEGRATOR_TOOLS, readTools, type EosTool } from "@/domain/eos";

import { pool } from "./db";

/**
 * The EOS tools the owner gave one Integrator. Called only by the checks in auth.ts, which decide who is asking;
 * the owner's own page for changing them is in eos-db.ts.
 */
export async function eosToolsForStaff(staffId: string): Promise<EosTool[]> {
  const row = (await (await pool()).query<{ tools: string[] }>("SELECT tools FROM eos_access WHERE staff_id = $1", [staffId])).rows[0];
  return row ? readTools(row.tools) : [...DEFAULT_INTEGRATOR_TOOLS];
}
