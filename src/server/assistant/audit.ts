import "server-only";

import { pool } from "../db";
import type { Caller } from "./oauth";

export interface AuditEntry {
  id: string;
  at: string;
  client_name: string | null;
  surface: string;
  action: string;
  target_id: string | null;
  outcome: string;
}

/** Records one assistant call. Never throws: a failed log line must not fail the call. */
export async function audit(entry: { caller: Caller | null; surface: "mcp" | "rest" | "oauth"; action: string; targetId?: string | null; outcome: string; ip?: string | null }): Promise<void> {
  try {
    await (await pool()).query("INSERT INTO api_audit_log (grant_id, client_name, surface, action, target_id, outcome, ip) VALUES ($1, $2, $3, $4, $5, $6, $7)", [
      entry.caller?.grantId ?? null,
      entry.caller?.clientName ?? null,
      entry.surface,
      entry.action.slice(0, 60),
      entry.targetId?.slice(0, 80) ?? null,
      entry.outcome.slice(0, 60),
      entry.ip?.slice(0, 64) ?? null,
    ]);
  } catch (error) {
    console.error("audit log write failed:", error instanceof Error ? error.message : "unknown error");
  }
}

export async function listAudit(limit = 200): Promise<AuditEntry[]> {
  const result = await (await pool()).query<AuditEntry>(
    "SELECT id::text, at::text, client_name, surface, action, target_id, outcome FROM api_audit_log ORDER BY at DESC, id DESC LIMIT $1",
    [limit],
  );
  return result.rows;
}
