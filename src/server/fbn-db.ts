import "server-only";

import type { PoolClient } from "pg";

import type { FbnFiling, FbnOwner, LeadStatus } from "@/domain/fbn";

import { pool } from "./db";

/** Queries for FBN leads. The tables are in db.ts. */

export type SendMode = "test" | "live";

export interface LeadRow {
  file_number: string;
  created_at: string;
  recording_date: string | null;
  business_names: string[];
  street: string;
  city: string;
  state: string;
  zip: string;
  address_key: string;
  business_type: string | null;
  owners: FbnOwner[];
  first_name: string | null;
  status: LeadStatus;
  reason: string | null;
  decided_by: string | null;
  send_mode: SendMode | null;
  send_claimed_at: string | null;
  lob_postcard_id: string | null;
  lob_url: string | null;
  expected_delivery_date: string | null;
  cost_cents: number | null;
  sent_at: string | null;
  send_error: string | null;
  /** True when this lead's street address is on the Do not mail list (fbn_suppressions). */
  address_suppressed: boolean;
}

export interface FbnSettings {
  auto_send: boolean;
  daily_cap: number;
  monthly_cap_cents: number;
  postcard_cost_cents: number | null;
  front_template_id: string | null;
  back_template_id: string | null;
  from_name: string | null;
  from_company: string | null;
  from_line1: string | null;
  from_line2: string | null;
  from_city: string | null;
  from_state: string | null;
  from_zip: string | null;
  last_run_at: string | null;
  last_result: string | null;
}

// created_at as text: pg returns a Date object otherwise, and the page cuts the day out of it with slice.
const LEAD_COLUMNS = `file_number, created_at::text AS created_at, to_char(recording_date, 'YYYY-MM-DD') AS recording_date, business_names, street, city, state, zip,
  address_key, business_type, owners, first_name, status, reason, decided_by, send_mode, send_claimed_at, lob_postcard_id, lob_url,
  to_char(expected_delivery_date, 'YYYY-MM-DD') AS expected_delivery_date, cost_cents, sent_at, send_error,
  EXISTS (SELECT 1 FROM fbn_suppressions s WHERE s.address_key = fbn_leads.address_key) AS address_suppressed`;

/**
 * Leads never handed to Lob. A failed or approved lead that keeps a claim (send_mode) may have reached Lob,
 * so it is left as it is, with its note, when an address goes on the Do not mail list.
 */
const UNSENT = "(status IN ('new', 'picked', 'skipped') OR (status IN ('failed', 'approved') AND send_mode IS NULL))";

/** Runs `work` in one transaction on one connection. */
async function inTransaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Takes a lock on one street address until the transaction ends. Everything that decides whether an address
 * may be mailed takes it (adding a filing, Do not mail, claiming a send), so those never interleave.
 */
async function lockAddress(client: PoolClient, addressKey: string): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('fbn-address'), hashtext($1))", [addressKey]);
}

// ---------------------------------------------------------------------------
// Do not mail list
// ---------------------------------------------------------------------------

/** True when the owner put this address on the Do not mail list. Throws when the list cannot be read. */
export async function isAddressSuppressed(addressKey: string): Promise<boolean> {
  const result = await (await pool()).query("SELECT 1 FROM fbn_suppressions WHERE address_key = $1", [addressKey]);
  return result.rowCount === 1;
}

export interface DoNotMailResult {
  /** False when the file number is unknown, or the lead and its address were already blocked. */
  changed: boolean;
  /** Other unsent filings at the same address that were marked Do not mail too. */
  alsoBlocked: number;
  /** Filings at this address claimed for a send that Lob never confirmed: a card may already be with Lob. */
  inFlight: number;
  /** Filings at this address that were already mailed. */
  mailed: number;
}

/**
 * The owner marks a filing Do not mail. Its street address goes on the Do not mail list for good, and every
 * unsent filing at that address is marked Do not mail too. A lead already mailed, or being sent, keeps its
 * status; the result says so, because the app cannot take back a card Lob already has.
 */
export async function markDoNotMail(fileNumber: string): Promise<DoNotMailResult> {
  const none: DoNotMailResult = { changed: false, alsoBlocked: 0, inFlight: 0, mailed: 0 };
  return inTransaction(async (client) => {
    const found = await client.query<{ address_key: string }>("SELECT address_key FROM fbn_leads WHERE file_number = $1", [fileNumber]);
    const key = found.rows[0]?.address_key;
    if (key === undefined) return none;
    await lockAddress(client, key);
    const listed = await client.query(
      "INSERT INTO fbn_suppressions (address_key, source_file_number, reason) VALUES ($1, $2, 'marked Do not mail by the owner') ON CONFLICT (address_key) DO NOTHING",
      [key, fileNumber],
    );
    const self = await client.query(
      `UPDATE fbn_leads SET status = 'do_not_mail', reason = 'marked Do not mail by the owner', decided_by = 'owner', send_error = NULL, updated_at = now()
       WHERE file_number = $1 AND ${UNSENT}`,
      [fileNumber],
    );
    const others = await client.query(
      `UPDATE fbn_leads SET status = 'do_not_mail', reason = 'same address as a filing marked Do not mail', decided_by = 'owner', send_error = NULL, updated_at = now()
       WHERE address_key = $1 AND file_number <> $2 AND ${UNSENT}`,
      [key, fileNumber],
    );
    const counts = await client.query<{ in_flight: number; mailed: number }>(
      `SELECT count(*) FILTER (WHERE status IN ('approved', 'failed') AND send_mode IS NOT NULL AND lob_postcard_id IS NULL)::int AS in_flight,
              count(*) FILTER (WHERE status = 'mailed')::int AS mailed
       FROM fbn_leads WHERE address_key = $1`,
      [key],
    );
    return {
      changed: (listed.rowCount ?? 0) > 0 || (self.rowCount ?? 0) > 0,
      alsoBlocked: others.rowCount ?? 0,
      inFlight: counts.rows[0]?.in_flight ?? 0,
      mailed: counts.rows[0]?.mailed ?? 0,
    };
  });
}

// ---------------------------------------------------------------------------
// Reports and filings
// ---------------------------------------------------------------------------

export async function isReportRead(messageId: string): Promise<boolean> {
  const result = await (await pool()).query("SELECT 1 FROM fbn_reports WHERE message_id = $1", [messageId]);
  return result.rowCount === 1;
}

export async function recordReport(report: { messageId: string; receivedAt: Date; filings: number; abandonments: number; badRows: number; result: string }): Promise<void> {
  await (await pool()).query(
    `INSERT INTO fbn_reports (message_id, received_at, filings, abandonments, bad_rows, result) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (message_id) DO NOTHING`,
    [report.messageId, report.receivedAt, report.filings, report.abandonments, report.badRows, report.result.slice(0, 300)],
  );
}

/** True when a postcard was already sent, or is being sent, to this address in any mode that counts. */
export async function isAddressTaken(addressKey: string): Promise<boolean> {
  const result = await (await pool()).query("SELECT 1 FROM fbn_leads WHERE address_key = $1 AND send_mode = 'live' LIMIT 1", [addressKey]);
  return result.rowCount !== null && result.rowCount > 0;
}

/**
 * Adds a filing. A file number already on record is left as it is. A filing at an address on the Do not
 * mail list is stored as do_not_mail whatever the sorting said. Throws, adding nothing, when the list cannot
 * be checked.
 */
export async function insertLead(lead: {
  filing: FbnFiling;
  messageId: string;
  addressKey: string;
  firstName: string | null;
  status: Extract<LeadStatus, "new" | "picked" | "skipped">;
  reason: string;
  decidedBy: "rules" | "ai" | null;
}): Promise<{ added: boolean; doNotMail: boolean }> {
  const { filing } = lead;
  return inTransaction(async (client) => {
    await lockAddress(client, lead.addressKey);
    const result = await client.query<{ status: string }>(
      `INSERT INTO fbn_leads (file_number, report_message_id, recording_date, business_names, street, city, state, zip, address_key,
         business_type, owners, first_name, status, reason, decided_by)
       SELECT $1::text, $2::text, $3::date, $4::text[], $5::text, $6::text, $7::text, $8::text, $9::text, $10::text, $11::jsonb, $12::text,
         CASE WHEN checked.blocked THEN 'do_not_mail' ELSE $13::text END,
         CASE WHEN checked.blocked THEN 'this address is on the Do not mail list' ELSE $14::text END,
         CASE WHEN checked.blocked THEN 'owner' ELSE $15::text END
       FROM (SELECT EXISTS (SELECT 1 FROM fbn_suppressions WHERE address_key = $9::text) AS blocked) AS checked
       ON CONFLICT (file_number) DO NOTHING
       RETURNING status`,
      [
        filing.fileNumber,
        lead.messageId,
        filing.recordingDate,
        filing.businessNames.slice(0, 20),
        filing.street,
        filing.city,
        filing.state,
        filing.zip,
        lead.addressKey,
        filing.businessType,
        JSON.stringify(filing.owners.slice(0, 20)),
        lead.firstName,
        lead.status,
        lead.reason.slice(0, 300),
        lead.decidedBy,
      ],
    );
    const row = result.rows[0];
    return { added: row !== undefined, doNotMail: row?.status === "do_not_mail" };
  });
}

/** The leads of the last `days` days by recording date, newest first. */
export async function listRecentLeads(days: number): Promise<LeadRow[]> {
  const result = await (await pool()).query<LeadRow>(
    `SELECT ${LEAD_COLUMNS} FROM fbn_leads
     WHERE COALESCE(recording_date, created_at::date) >= (now() AT TIME ZONE 'America/Los_Angeles')::date - $1::int
     ORDER BY COALESCE(recording_date, created_at::date) DESC, status, file_number`,
    [days],
  );
  return result.rows;
}

export async function getLead(fileNumber: string): Promise<LeadRow | null> {
  const result = await (await pool()).query<LeadRow>(`SELECT ${LEAD_COLUMNS} FROM fbn_leads WHERE file_number = $1`, [fileNumber]);
  return result.rows[0] ?? null;
}

/** Statuses the owner may change a lead from. A lead being sent, or sent, cannot be changed. */
const OWNER_EDITABLE = ["new", "picked", "skipped", "failed"];

/** The owner moves a lead to picked or skipped. A lead at an address on the Do not mail list cannot be picked. Do not mail is markDoNotMail. */
export async function setLeadStatusByOwner(fileNumber: string, status: "picked" | "skipped"): Promise<boolean> {
  const reason = status === "picked" ? "picked by the owner" : "skipped by the owner";
  const result = await (await pool()).query(
    `UPDATE fbn_leads SET status = $2, reason = $3, decided_by = 'owner', send_error = NULL, updated_at = now()
     WHERE file_number = $1 AND status = ANY($4::text[])
       AND ($2 <> 'picked' OR NOT EXISTS (SELECT 1 FROM fbn_suppressions s WHERE s.address_key = fbn_leads.address_key))`,
    [fileNumber, status, reason, OWNER_EDITABLE],
  );
  return result.rowCount === 1;
}

/**
 * Approves the ticked picked leads of one recording day. Picked leads of that day that were unticked
 * become skipped. Returns how many were approved.
 */
export async function approveDay(day: string, fileNumbers: string[]): Promise<number> {
  const database = await pool();
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    const approved = await client.query(
      `UPDATE fbn_leads SET status = 'approved', approved_at = now(), decided_by = 'owner', updated_at = now()
       WHERE recording_date = $1::date AND status = 'picked' AND file_number = ANY($2::text[])`,
      [day, fileNumbers],
    );
    await client.query(
      `UPDATE fbn_leads SET status = 'skipped', reason = 'unticked by the owner', decided_by = 'owner', updated_at = now()
       WHERE recording_date = $1::date AND status = 'picked' AND NOT (file_number = ANY($2::text[]))`,
      [day, fileNumbers],
    );
    await client.query("COMMIT");
    return approved.rowCount ?? 0;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Auto-send: approves every picked lead from these reports. */
export async function approvePickedFromReports(messageIds: string[]): Promise<number> {
  const result = await (await pool()).query(
    `UPDATE fbn_leads SET status = 'approved', approved_at = now(), decided_by = 'auto-send', updated_at = now()
     WHERE status = 'picked' AND report_message_id = ANY($1::text[])`,
    [messageIds],
  );
  return result.rowCount ?? 0;
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/**
 * Approved leads that may be sent now, oldest first: never claimed, or claimed in this mode by a send that
 * did not finish (between 10 minutes and 23 hours ago, inside Lob's 24-hour idempotency window, so the same
 * key makes no second postcard).
 */
export async function listSendable(mode: SendMode, limit: number): Promise<LeadRow[]> {
  const result = await (await pool()).query<LeadRow>(
    `SELECT ${LEAD_COLUMNS} FROM fbn_leads
     WHERE status = 'approved' AND lob_postcard_id IS NULL
       AND (send_mode IS NULL OR (send_mode = $1 AND send_claimed_at < now() - interval '10 minutes' AND send_claimed_at > now() - interval '23 hours'))
     ORDER BY approved_at, file_number LIMIT $2`,
    [mode, limit],
  );
  return result.rows;
}

/** Approved leads whose unfinished send is too old to retry safely. They need a look in the Lob dashboard. */
export async function failStaleClaims(): Promise<number> {
  const result = await (await pool()).query(
    `UPDATE fbn_leads SET status = 'failed', updated_at = now(),
       send_error = 'A send did not finish over a day ago. Check the Lob dashboard for this business before sending again.'
     WHERE status = 'approved' AND lob_postcard_id IS NULL AND send_mode IS NOT NULL AND send_claimed_at <= now() - interval '23 hours'`,
  );
  return result.rowCount ?? 0;
}

/**
 * Claims a lead for sending, holding the address lock while it checks the Do not mail list. Returns
 * "claimed"; "suppressed" when the address is on the Do not mail list (the lead is then marked do_not_mail,
 * or failed if an earlier send of it was never confirmed); "address-taken" when another lead at the same
 * address was already claimed in this mode (the lead is then skipped); or "gone" when it is no longer
 * approved. Throws, claiming nothing, when the Do not mail list cannot be checked.
 */
export async function claimForSend(fileNumber: string, mode: SendMode): Promise<"claimed" | "suppressed" | "address-taken" | "gone"> {
  try {
    return await inTransaction(async (client) => {
      const found = await client.query<{ address_key: string; send_mode: SendMode | null }>(
        "SELECT address_key, send_mode FROM fbn_leads WHERE file_number = $1 AND status = 'approved' AND lob_postcard_id IS NULL AND (send_mode IS NULL OR send_mode = $2)",
        [fileNumber, mode],
      );
      const row = found.rows[0];
      if (row === undefined) return "gone";
      await lockAddress(client, row.address_key);
      const blocked = await client.query("SELECT 1 FROM fbn_suppressions WHERE address_key = $1", [row.address_key]);
      if (blocked.rowCount === 1) {
        await markBlockedAtSend(client, fileNumber, row.send_mode !== null);
        return "suppressed";
      }
      const result = await client.query(
        `UPDATE fbn_leads SET send_mode = $2, send_claimed_at = now(), send_error = NULL, updated_at = now()
         WHERE file_number = $1 AND status = 'approved' AND lob_postcard_id IS NULL AND (send_mode IS NULL OR send_mode = $2)`,
        [fileNumber, mode],
      );
      return result.rowCount === 1 ? "claimed" : "gone";
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "23505") throw error;
    await (await pool()).query(
      `UPDATE fbn_leads SET status = 'skipped', reason = 'a postcard already went to this address', decided_by = 'rules', updated_at = now()
       WHERE file_number = $1 AND status = 'approved' AND send_mode IS NULL`,
      [fileNumber],
    );
    return "address-taken";
  }
}

const BLOCKED_RETRY_NOTE =
  "This address was put on the Do not mail list while an earlier send was not confirmed by Lob. Nothing more was sent. Check the Lob dashboard for this business and cancel the postcard there if it is listed.";

/**
 * Stops a lead whose address is on the Do not mail list. A lead never handed to Lob becomes do_not_mail and
 * lets go of any claim. One whose earlier send was never confirmed becomes failed and keeps its claim, so its
 * address stays taken in that mode, and the owner is told to look in the Lob dashboard.
 */
async function markBlockedAtSend(client: Pick<PoolClient, "query">, fileNumber: string, earlierAttempt: boolean): Promise<void> {
  await client.query(
    `UPDATE fbn_leads SET
       status = CASE WHEN $2::boolean THEN 'failed' ELSE 'do_not_mail' END,
       reason = CASE WHEN $2::boolean THEN reason ELSE 'this address is on the Do not mail list' END,
       send_error = CASE WHEN $2::boolean THEN $3 ELSE NULL END,
       send_mode = CASE WHEN $2::boolean THEN send_mode ELSE NULL END,
       send_claimed_at = CASE WHEN $2::boolean THEN send_claimed_at ELSE NULL END,
       decided_by = CASE WHEN $2::boolean THEN decided_by ELSE 'owner' END,
       updated_at = now()
     WHERE file_number = $1 AND status = 'approved' AND lob_postcard_id IS NULL`,
    [fileNumber, earlierAttempt, BLOCKED_RETRY_NOTE],
  );
}

/**
 * The last check before a postcard is created, after the claim and Lob's address check. `earlierAttempt` is
 * true when the lead was already claimed before this send (a retry of an unconfirmed send).
 */
export async function stopIfSuppressed(lead: { file_number: string; address_key: string }, earlierAttempt: boolean): Promise<boolean> {
  if (!(await isAddressSuppressed(lead.address_key))) return false;
  await markBlockedAtSend(await pool(), lead.file_number, earlierAttempt);
  return true;
}

export async function recordSent(fileNumber: string, sent: { postcardId: string; url: string | null; expectedDeliveryDate: string | null; costCents: number }): Promise<void> {
  await (await pool()).query(
    `UPDATE fbn_leads SET status = 'mailed', lob_postcard_id = $2, lob_url = $3, expected_delivery_date = $4::date, cost_cents = $5,
       sent_at = now(), send_error = NULL, updated_at = now()
     WHERE file_number = $1`,
    [fileNumber, sent.postcardId, sent.url, sent.expectedDeliveryDate, sent.costCents],
  );
}

/** A send that certainly made no postcard: the lead fails and its address claim is let go. */
export async function recordSendFailed(fileNumber: string, reason: string): Promise<void> {
  await (await pool()).query(
    `UPDATE fbn_leads SET status = 'failed', send_error = $2, send_mode = NULL, send_claimed_at = NULL, updated_at = now()
     WHERE file_number = $1 AND lob_postcard_id IS NULL`,
    [fileNumber, reason.slice(0, 300)],
  );
}

/** A send that may or may not have reached Lob: the claim stays, so a retry reuses the same idempotency key. */
export async function recordSendUnsure(fileNumber: string, reason: string): Promise<void> {
  await (await pool()).query("UPDATE fbn_leads SET send_error = $2, updated_at = now() WHERE file_number = $1", [fileNumber, reason.slice(0, 300)]);
}

/**
 * Postcards claimed in this mode today and this month (Pacific time). Claims count even before Lob answers,
 * so the caps can never be passed.
 */
export async function sendTotals(mode: SendMode): Promise<{ sentToday: number; spentThisMonthCents: number; countedThisMonth: number }> {
  const result = await (await pool()).query<{ today: string; month_cents: string; month_count: string }>(
    `SELECT
       count(*) FILTER (WHERE (send_claimed_at AT TIME ZONE 'America/Los_Angeles')::date = (now() AT TIME ZONE 'America/Los_Angeles')::date) AS today,
       COALESCE(sum(COALESCE(cost_cents, $2)) FILTER (WHERE date_trunc('month', send_claimed_at AT TIME ZONE 'America/Los_Angeles') = date_trunc('month', now() AT TIME ZONE 'America/Los_Angeles')), 0) AS month_cents,
       count(*) FILTER (WHERE date_trunc('month', send_claimed_at AT TIME ZONE 'America/Los_Angeles') = date_trunc('month', now() AT TIME ZONE 'America/Los_Angeles')) AS month_count
     FROM fbn_leads WHERE send_mode = $1 AND send_claimed_at IS NOT NULL`,
    [mode, (await getFbnSettings()).postcard_cost_cents ?? 0],
  );
  const row = result.rows[0];
  return { sentToday: Number(row?.today ?? 0), spentThisMonthCents: Number(row?.month_cents ?? 0), countedThisMonth: Number(row?.month_count ?? 0) };
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

export async function getFbnSettings(): Promise<FbnSettings> {
  const database = await pool();
  await database.query("INSERT INTO fbn_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING");
  const result = await database.query<FbnSettings>(
    `SELECT auto_send, daily_cap, monthly_cap_cents, postcard_cost_cents, front_template_id, back_template_id, from_name, from_company,
       from_line1, from_line2, from_city, from_state, from_zip, last_run_at, last_result FROM fbn_settings WHERE id = 1`,
  );
  const settings = result.rows[0];
  if (!settings) throw new Error("FBN settings row is missing");
  return settings;
}

export type EditableSettings = Omit<FbnSettings, "last_run_at" | "last_result">;

export async function saveFbnSettings(settings: EditableSettings): Promise<void> {
  await getFbnSettings();
  await (await pool()).query(
    `UPDATE fbn_settings SET auto_send = $1, daily_cap = $2, monthly_cap_cents = $3, postcard_cost_cents = $4, front_template_id = $5,
       back_template_id = $6, from_name = $7, from_company = $8, from_line1 = $9, from_line2 = $10, from_city = $11, from_state = $12, from_zip = $13
     WHERE id = 1`,
    [
      settings.auto_send,
      settings.daily_cap,
      settings.monthly_cap_cents,
      settings.postcard_cost_cents,
      settings.front_template_id,
      settings.back_template_id,
      settings.from_name,
      settings.from_company,
      settings.from_line1,
      settings.from_line2,
      settings.from_city,
      settings.from_state,
      settings.from_zip,
    ],
  );
}

export async function recordFbnRun(result: string): Promise<void> {
  await getFbnSettings();
  await (await pool()).query("UPDATE fbn_settings SET last_run_at = now(), last_result = $1 WHERE id = 1", [result.slice(0, 500)]);
}
