import "server-only";

import { businessToday } from "@/domain/pricing";
import {
  ACTIVE_DEPARTMENTS,
  DEFAULT_SETTINGS,
  DIGITIZE_TRIGGERS,
  checklist,
  isDepartment,
  jobRef,
  phaseOf,
  suggestDepartment,
  suggestPerson,
  waitingOn,
  type Department,
  type JobFacts,
  type JobView,
  type ProductionSettings,
  type StaffOption,
} from "@/domain/production";

import { requireAdmin, requireOwner, requireStaff, type CurrentUser } from "./auth";
import { pool } from "./db";

/**
 * Jobs and the production board. Every exported function checks who is asking itself:
 * the office (owner and front office) confirms jobs and marks checks; anyone signed in, production staff
 * included, can read the board and start or finish a job. Nothing here reads or returns a price.
 */

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const SETTING_KEYS = ["embroidery_person_id", "dtf_person_id", "digitize_at", "embroidery_proof_required"] as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function readSettings(): Promise<ProductionSettings> {
  const result = await (await pool()).query<{ key: string; value: string }>("SELECT key, value FROM production_settings WHERE key = ANY($1)", [[...SETTING_KEYS]]);
  const value = (key: (typeof SETTING_KEYS)[number]) => result.rows.find((row) => row.key === key)?.value ?? null;
  const person = (key: (typeof SETTING_KEYS)[number]) => {
    const id = value(key);
    return id !== null && UUID.test(id) ? id : null;
  };
  const digitizeAt = DIGITIZE_TRIGGERS.find((trigger) => trigger === value("digitize_at")) ?? DEFAULT_SETTINGS.digitizeAt;
  const proof = value("embroidery_proof_required");
  return {
    embroideryPersonId: person("embroidery_person_id"),
    dtfPersonId: person("dtf_person_id"),
    digitizeAt,
    embroideryProofRequired: proof === null ? DEFAULT_SETTINGS.embroideryProofRequired : proof === "yes",
  };
}

export async function getProductionSettings(): Promise<ProductionSettings> {
  await requireStaff();
  return readSettings();
}

export async function saveProductionSettings(settings: ProductionSettings): Promise<void> {
  await requireOwner();
  const rows: Array<[string, string | null]> = [
    ["embroidery_person_id", settings.embroideryPersonId],
    ["dtf_person_id", settings.dtfPersonId],
    ["digitize_at", settings.digitizeAt],
    ["embroidery_proof_required", settings.embroideryProofRequired ? "yes" : "no"],
  ];
  const database = await pool();
  for (const [key, value] of rows) {
    if (value === null) await database.query("DELETE FROM production_settings WHERE key = $1", [key]);
    else
      await database.query(
        "INSERT INTO production_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()",
        [key, value],
      );
  }
}

/** Everyone who can be given a job: active staff, production first. */
export async function listAssignableStaff(): Promise<StaffOption[]> {
  await requireStaff();
  return readStaff();
}

async function readStaff(): Promise<StaffOption[]> {
  const result = await (await pool()).query<StaffOption>(
    "SELECT id::text, name, role, active FROM staff WHERE active AND role IN ('integrator', 'front-office', 'production') ORDER BY role = 'production' DESC, lower(name)",
  );
  return result.rows;
}

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

/**
 * Gives every approved or paid quote a job, with the suggested department and person. Unconfirmed until
 * staff confirm. Safe to run on every page load: a quote that already has a job is left alone.
 */
async function syncJobs(settings: ProductionSettings): Promise<void> {
  const database = await pool();
  const missing = await database.query<{ id: string; decoration_method: string | null }>(
    `SELECT q.id::text, q.decoration_method FROM quotes q
      WHERE q.status IN ('approved', 'paid') AND NOT EXISTS (SELECT 1 FROM jobs j WHERE j.quote_id = q.id)
      LIMIT 500`,
  );
  if (missing.rows.length === 0) return;
  const staff = await readStaff();
  for (const quote of missing.rows) {
    const department = suggestDepartment(quote.decoration_method);
    await database.query(
      `INSERT INTO jobs (id, quote_id, department, assignee_id) VALUES (gen_random_uuid(), $1, $2, $3) ON CONFLICT (quote_id) DO NOTHING`,
      [quote.id, department, suggestPerson(department, settings, staff)],
    );
  }
}

interface JobRow {
  id: string;
  quote_id: string;
  quote_status: string;
  customer_name: string | null;
  company_name: string | null;
  quantity: number | null;
  garment_color: string | null;
  product: string | null;
  placement: string | null;
  requested_date: string | null;
  garment_source: string | null;
  paid_at: string | null;
  department: string | null;
  assignee_id: string | null;
  assignee_name: string | null;
  confirmed_at: string | null;
  garments_ordered_at: string | null;
  garments_received_at: string | null;
  proof_approved_at: string | null;
  started_at: string | null;
  done_at: string | null;
  has_dst: boolean;
}

const iso = (column: string) => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;

// The logo counts as digitized once a DST is attached and no digitizing order for the quote is still out.
// A garment order counts as placed when staff marked it, or when its draft has moved past "not sent".
const JOB_SELECT = `
  SELECT j.id::text, j.quote_id::text, q.status AS quote_status, q.customer_name, q.company_name, q.quantity, q.garment_color, q.product,
    q.placement, q.requested_date, q.garment_source, ${iso("q.paid_at")} AS paid_at,
    j.department, j.assignee_id::text, s.name AS assignee_name, ${iso("j.confirmed_at")} AS confirmed_at,
    ${iso("COALESCE(j.garments_ordered_at, CASE WHEN g.status IS NOT NULL AND g.status <> 'draft-not-sent' THEN g.updated_at END)")} AS garments_ordered_at,
    ${iso("j.garments_received_at")} AS garments_received_at, ${iso("j.proof_approved_at")} AS proof_approved_at,
    ${iso("j.started_at")} AS started_at, ${iso("j.done_at")} AS done_at,
    EXISTS (SELECT 1 FROM attachments a WHERE a.owner_type = 'quote' AND a.owner_id = q.id AND lower(a.file_name) LIKE '%.dst')
      AND NOT EXISTS (SELECT 1 FROM digitizing_orders d WHERE d.quote_id = q.id AND d.status IN ('sent', 'review', 'revision')) AS has_dst
  FROM jobs j
  JOIN quotes q ON q.id = j.quote_id
  LEFT JOIN staff s ON s.id = j.assignee_id
  LEFT JOIN garment_orders g ON g.quote_id = q.id
  WHERE q.status IN ('approved', 'paid')`;

function factsOf(row: JobRow): JobFacts {
  return {
    department: isDepartment(row.department) ? row.department : null,
    quoteStatus: row.quote_status,
    paidAt: row.paid_at,
    garmentSource: row.garment_source,
    garmentsOrderedAt: row.garments_ordered_at,
    garmentsReceivedAt: row.garments_received_at,
    hasDst: row.has_dst,
    proofApprovedAt: row.proof_approved_at,
  };
}

function toView(row: JobRow, settings: ProductionSettings): JobView {
  const facts = factsOf(row);
  const title = [row.quantity, row.garment_color, row.product].filter((part) => part !== null && part !== "").join(" ");
  return {
    id: row.id,
    quoteId: row.quote_id,
    ref: jobRef(row.quote_id),
    customer: row.company_name || row.customer_name || "No name yet",
    title: [title || "No job details", row.placement].filter(Boolean).join(" · "),
    due: row.requested_date,
    department: facts.department,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    confirmed: row.confirmed_at !== null,
    phase: phaseOf(facts, { startedAt: row.started_at, doneAt: row.done_at }, settings),
    checks: checklist(facts, settings),
    waiting: waitingOn(facts, settings),
    startedAt: row.started_at,
    doneAt: row.done_at,
  };
}

/**
 * Open jobs, plus jobs finished in the last day and a half so the board can count what was done today.
 * Gives every approved or paid quote its job first.
 */
export async function listJobs(): Promise<{ jobs: JobView[]; settings: ProductionSettings }> {
  await requireStaff();
  const settings = await readSettings();
  await syncJobs(settings);
  const result = await (await pool()).query<JobRow>(`${JOB_SELECT} AND (j.done_at IS NULL OR j.done_at > now() - interval '36 hours') LIMIT 1000`);
  return { jobs: result.rows.map((row) => toView(row, settings)), settings };
}

/** True when the job was finished today, on the shop's calendar. */
export function doneToday(job: JobView, today: string = businessToday()): boolean {
  return job.doneAt !== null && businessToday(new Date(job.doneAt)) === today;
}

/** The job for one quote, made now if the quote is approved or paid and has none. Null otherwise. */
export async function getJobForQuote(quoteId: string): Promise<{ job: JobView; settings: ProductionSettings } | null> {
  await requireAdmin();
  const settings = await readSettings();
  await syncJobs(settings);
  const result = await (await pool()).query<JobRow>(`${JOB_SELECT} AND j.quote_id = $1`, [quoteId]);
  const row = result.rows[0];
  return row ? { job: toView(row, settings), settings } : null;
}

async function readJob(jobId: string): Promise<{ row: JobRow; settings: ProductionSettings } | null> {
  const settings = await readSettings();
  const result = await (await pool()).query<JobRow>(`${JOB_SELECT} AND j.id = $1`, [jobId]);
  const row = result.rows[0];
  return row ? { row, settings } : null;
}

/** Who did something, for the record: a staff id, or "owner". */
const actor = (user: CurrentUser) => user.staffId ?? "owner";

/** Sets the department and person and marks them confirmed. Only an active department and an active person. */
export async function confirmJob(jobId: string, department: Department, assigneeId: string | null): Promise<boolean> {
  const user = await requireAdmin();
  if (!ACTIVE_DEPARTMENTS.includes(department)) return false;
  if (assigneeId !== null && !(await readStaff()).some((person) => person.id === assigneeId)) return false;
  const result = await (await pool()).query(
    `UPDATE jobs SET department = $2, assignee_id = $3, confirmed_at = now(), confirmed_by = $4, updated_at = now()
      WHERE id = $1 AND done_at IS NULL`,
    [jobId, department, assigneeId, actor(user)],
  );
  return result.rowCount === 1;
}

export const JOB_MARKS = ["garments-ordered", "garments-received", "proof-approved"] as const;
export type JobMark = (typeof JOB_MARKS)[number];

const MARK_COLUMNS: Record<JobMark, string> = {
  "garments-ordered": "garments_ordered_at",
  "garments-received": "garments_received_at",
  "proof-approved": "proof_approved_at",
};

/** The office marks a check done, or takes the mark back. A job already finished is not changed. */
export async function setJobMark(jobId: string, mark: JobMark, on: boolean): Promise<boolean> {
  await requireAdmin();
  const column = MARK_COLUMNS[mark];
  const result = await (await pool()).query(
    `UPDATE jobs SET ${column} = ${on ? "COALESCE(" + column + ", now())" : "NULL"}, updated_at = now() WHERE id = $1 AND done_at IS NULL`,
    [jobId],
  );
  return result.rowCount === 1;
}

export type FloorResult = "started" | "done" | "not-ready" | "not-yours" | "not-found" | "not-started";

/** Production staff may only work their own jobs or ones nobody has; the office may work any. */
function mayWork(user: CurrentUser, row: JobRow): boolean {
  return user.role !== "production" || row.assignee_id === null || row.assignee_id === user.staffId;
}

/** Starts a job. Only a job that is ready to run, not already started. */
export async function startJob(jobId: string): Promise<FloorResult> {
  const user = await requireStaff();
  const found = await readJob(jobId);
  if (found === null) return "not-found";
  if (!mayWork(user, found.row)) return "not-yours";
  const view = toView(found.row, found.settings);
  if (view.phase !== "ready") return "not-ready";
  const result = await (await pool()).query("UPDATE jobs SET started_at = now(), updated_at = now() WHERE id = $1 AND started_at IS NULL AND done_at IS NULL", [jobId]);
  return result.rowCount === 1 ? "started" : "not-ready";
}

/** Finishes a started job. */
export async function finishJob(jobId: string): Promise<FloorResult> {
  const user = await requireStaff();
  const found = await readJob(jobId);
  if (found === null) return "not-found";
  if (!mayWork(user, found.row)) return "not-yours";
  const result = await (await pool()).query(
    "UPDATE jobs SET done_at = now(), done_by = $2, updated_at = now() WHERE id = $1 AND started_at IS NOT NULL AND done_at IS NULL",
    [jobId, actor(user)],
  );
  return result.rowCount === 1 ? "done" : "not-started";
}

/** The newest DST on a job's quote, for the floor's Open DST button. Anyone signed in; no prices involved. */
export async function getJobDst(jobId: string): Promise<{ fileName: string; bytes: Buffer } | null> {
  await requireStaff();
  const result = await (await pool()).query<{ file_name: string; bytes: Buffer }>(
    `SELECT a.file_name, a.bytes FROM jobs j JOIN quotes q ON q.id = j.quote_id
       JOIN attachments a ON a.owner_type = 'quote' AND a.owner_id = q.id AND lower(a.file_name) LIKE '%.dst'
      WHERE j.id = $1 AND q.status IN ('approved', 'paid') ORDER BY a.created_at DESC LIMIT 1`,
    [jobId],
  );
  const row = result.rows[0];
  return row ? { fileName: row.file_name, bytes: row.bytes } : null;
}
