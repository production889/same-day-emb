import "server-only";

import {
  FBN_ATTACHMENT,
  FBN_SENDER,
  FBN_SUBJECT,
  addressKey,
  capRoom,
  classifyByKeywords,
  greetingFirstName,
  readFbnReport,
  type FbnFiling,
} from "@/domain/fbn";

import { sortUnclearBusinesses } from "./ai/fbn-sort";
import {
  approvePickedFromReports,
  claimForSend,
  failStaleClaims,
  getFbnSettings,
  insertLead,
  isAddressTaken,
  isReportRead,
  listSendable,
  recordFbnRun,
  recordReport,
  recordSendFailed,
  recordSendUnsure,
  stopIfSuppressed,
  recordSent,
  sendTotals,
  type FbnSettings,
  type LeadRow,
} from "./fbn-db";
import { fetchFbnReports, isGmailConfigured } from "./gmail";
import { LobError, createPostcard, isTemplateId, lobMode, verifyUsAddress, type LobRecipient } from "./lob";
import { siteUrl } from "./site-url";
import { alertOwnerByText } from "./texting";

/**
 * The FBN leads pipeline. Each morning: read the county's report from the sales mailbox, store every
 * filing once, pick likely customers, and text the owner. Postcards go out only when the owner presses
 * Approve & send, or when they turned Auto-send on. This file never texts, emails or calls a business.
 */

/** How far back the mailbox is searched for reports not yet read. */
const REPORT_DAYS = 14;

export function leadsReadiness(): { canRead: boolean; canSend: boolean; missing: string[] } {
  const missing = [
    ...(isGmailConfigured() ? [] : ["the Gmail connection (GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN)"]),
    ...(lobMode() !== null ? [] : ["LOB_API_KEY"]),
  ];
  return { canRead: isGmailConfigured(), canSend: lobMode() !== null, missing };
}

/** What in the settings stops sending, in plain words. Empty when sending can go ahead. */
export function settingsProblems(settings: FbnSettings): string[] {
  return [
    ...(isTemplateId(settings.front_template_id) ? [] : ["the front template ID"]),
    ...(isTemplateId(settings.back_template_id) ? [] : ["the back template ID"]),
    ...(settings.postcard_cost_cents && settings.postcard_cost_cents > 0 ? [] : ["the cost of one postcard"]),
    ...((settings.from_name || settings.from_company) && settings.from_line1 && settings.from_city && settings.from_state && settings.from_zip ? [] : ["the return address"]),
  ];
}

interface Sorted {
  filing: FbnFiling;
  status: "new" | "picked" | "skipped";
  reason: string;
  decidedBy: "rules" | "ai" | null;
}

/** Sorts one report's filings: keyword rules first, the AI for names the rules cannot place. */
async function sortFilings(filings: FbnFiling[]): Promise<Sorted[]> {
  const byRules = filings.map((filing) => ({ filing, keyword: classifyByKeywords(filing.businessNames) }));
  const unclear = byRules.filter((entry) => entry.keyword.decision === "unclear");
  const answers = await sortUnclearBusinesses(unclear.map((entry) => ({ key: entry.filing.fileNumber, names: entry.filing.businessNames })));
  return byRules.map(({ filing, keyword }) => {
    if (keyword.decision !== "unclear") return { filing, status: keyword.decision === "pick" ? "picked" : "skipped", reason: keyword.reason, decidedBy: "rules" };
    const answer = answers.get(filing.fileNumber);
    if (answer) return { filing, status: answer.decision === "pick" ? "picked" : "skipped", reason: `AI: ${answer.reason}`, decidedBy: "ai" };
    return { filing, status: "new", reason: "not sorted yet: the name is unclear and the AI did not answer", decidedBy: null };
  });
}

export interface RunResult {
  reports: number;
  filings: number;
  added: number;
  picked: number;
  sent: SendResult | null;
  note: string | null;
}

/** Reads new reports and stores their filings. Safe to run any number of times: nothing is added twice. */
export async function runFbnLeads(trigger: "schedule" | "owner"): Promise<RunResult> {
  const result: RunResult = { reports: 0, filings: 0, added: 0, picked: 0, sent: null, note: null };
  if (!isGmailConfigured()) {
    result.note = "The Gmail connection is not set up, so the county report could not be read.";
  } else {
    try {
      const reports = await fetchFbnReports({ sender: FBN_SENDER, subject: FBN_SUBJECT, attachment: FBN_ATTACHMENT }, REPORT_DAYS, isReportRead);
      const readIds: string[] = [];
      for (const email of reports) {
        const report = email.csv === null ? null : readFbnReport(email.csv);
        if (report === null) {
          await recordReport({ messageId: email.messageId, receivedAt: email.receivedAt, filings: 0, abandonments: 0, badRows: 0, result: "No readable FBN Listing.csv in this email." });
          continue;
        }
        result.reports += 1;
        result.filings += report.filings.length;
        for (const sorted of await sortFilings(report.filings)) {
          const key = addressKey(sorted.filing.street, sorted.filing.zip);
          const taken = sorted.status === "picked" && (await isAddressTaken(key));
          const stored = await insertLead({
            filing: sorted.filing,
            messageId: email.messageId,
            addressKey: key,
            firstName: greetingFirstName(sorted.filing),
            status: taken ? "skipped" : sorted.status,
            reason: taken ? "a postcard already went to this address" : sorted.reason,
            decidedBy: taken ? "rules" : sorted.decidedBy,
          });
          if (stored.added) {
            result.added += 1;
            if (sorted.status === "picked" && !taken && !stored.doNotMail) result.picked += 1;
          }
        }
        await recordReport({
          messageId: email.messageId,
          receivedAt: email.receivedAt,
          filings: report.filings.length,
          abandonments: report.abandonments,
          badRows: report.badRows,
          result: `${report.filings.length} filing(s), ${report.abandonments} abandonment(s) left out, ${report.badRows} unreadable row(s)`,
        });
        readIds.push(email.messageId);
      }
      const settings = await getFbnSettings();
      if (settings.auto_send && readIds.length > 0 && (await approvePickedFromReports(readIds)) > 0) result.sent = await sendApproved();
      if (reports.length === 0) result.note = "No new county report was found in the mailbox.";
    } catch (error) {
      console.error("FBN leads run failed:", error instanceof Error ? error.message : "unknown error");
      // Nothing about the failing report is recorded, so the next run reads it again from the start.
      result.note = "The run failed and stopped. See the server log.";
    }
  }

  const summary = `${result.filings} filing(s) came in, ${result.picked} picked${result.sent ? `, ${sentSummary(result.sent)}` : ""}${result.note ? `. ${result.note}` : ""}`;
  await recordFbnRun(summary).catch(() => {});
  // The owner hears about every scheduled run, and about a run by hand only when it found something.
  if (trigger === "schedule" || result.added > 0) await alertOwnerByText(`FBN leads: ${summary}. ${siteUrl()}/admin/leads`);
  return result;
}

export interface SendResult {
  mode: "test" | "live" | null;
  sent: number;
  failed: number;
  unsure: number;
  skipped: number;
  /** Approved leads not sent because their address is on the Do not mail list. */
  blocked: number;
  /** Approved leads left waiting because a cap was reached. */
  waiting: number;
  stoppedBy: "daily" | "monthly" | null;
  problem: string | null;
}

export function sentSummary(result: SendResult): string {
  const handled = result.sent + result.failed + result.unsure + result.skipped + result.blocked;
  if (result.problem && handled === 0) return result.problem;
  const parts = [`${result.sent} postcard(s) sent${result.mode === "test" ? " in TEST mode (nothing is printed or mailed)" : ""}`];
  if (result.failed) parts.push(`${result.failed} failed`);
  if (result.unsure) parts.push(`${result.unsure} not confirmed by Lob yet (will be retried safely)`);
  if (result.skipped) parts.push(`${result.skipped} skipped because that address already got one`);
  if (result.blocked) parts.push(`${result.blocked} not sent because the address is on the Do not mail list`);
  if (result.stoppedBy) parts.push(`stopped at the ${result.stoppedBy === "daily" ? "daily postcard" : "monthly spend"} cap with ${result.waiting} still waiting`);
  if (result.problem) parts.push(result.problem);
  return parts.join(", ");
}

/** The postcard's recipient: the business name at its business address. Lob allows 40 characters a name. */
function recipient(lead: LeadRow): LobRecipient {
  const name = lead.business_names[0] ?? "";
  const shortened = name.length <= 40 ? name : name.slice(0, 40).replace(/\s+\S*$/, "");
  return { name: shortened, company: null, line1: lead.street, line2: null, city: lead.city, state: lead.state, zip: lead.zip };
}

/** Sends every approved lead that fits under the caps. Every send is claimed first, so nothing goes twice. */
export async function sendApproved(): Promise<SendResult> {
  const mode = lobMode();
  const result: SendResult = { mode, sent: 0, failed: 0, unsure: 0, skipped: 0, blocked: 0, waiting: 0, stoppedBy: null, problem: null };
  if (mode === null) {
    result.problem = "Nothing was sent: LOB_API_KEY is not set.";
    return result;
  }
  const settings = await getFbnSettings();
  const missing = settingsProblems(settings);
  if (missing.length > 0) {
    result.problem = `Nothing was sent: the Leads settings need ${missing.join(", ")}.`;
    return result;
  }
  await failStaleClaims();
  const waiting = await listSendable(mode, 500);
  const totals = await sendTotals(mode);
  const room = capRoom({
    wanted: waiting.length,
    sentToday: totals.sentToday,
    dailyCap: settings.daily_cap,
    spentThisMonthCents: totals.spentThisMonthCents,
    monthlyCapCents: settings.monthly_cap_cents,
    costCents: settings.postcard_cost_cents ?? 0,
  });
  result.stoppedBy = room.stoppedBy;
  result.waiting = waiting.length - room.allowed;
  const from: LobRecipient = {
    name: settings.from_name,
    company: settings.from_company,
    line1: settings.from_line1 ?? "",
    line2: settings.from_line2,
    city: settings.from_city ?? "",
    state: settings.from_state ?? "",
    zip: settings.from_zip ?? "",
  };

  for (const lead of waiting.slice(0, room.allowed)) {
    // Fails closed: if the Do not mail list cannot be checked, nothing more is sent in this batch.
    let claim: Awaited<ReturnType<typeof claimForSend>>;
    try {
      claim = await claimForSend(lead.file_number, mode);
    } catch (error) {
      console.error("FBN send stopped at the claim:", error instanceof Error ? error.message : "unknown error");
      result.problem = "Sending stopped: the Do not mail list could not be checked. Nothing more was sent.";
      break;
    }
    if (claim === "address-taken") result.skipped += 1;
    if (claim === "suppressed") result.blocked += 1;
    if (claim !== "claimed") continue;
    const to = recipient(lead);
    const earlierAttempt = lead.send_mode !== null;
    try {
      const checked = await verifyUsAddress(to);
      if (checked.deliverability === "undeliverable") {
        await recordSendFailed(lead.file_number, "Lob's address check says this address is undeliverable.");
        result.failed += 1;
        continue;
      }
      // The last check, right before Lob is asked for the card: the owner may have marked the address
      // Do not mail while the claim and the address check ran.
      let stopped: boolean;
      try {
        stopped = await stopIfSuppressed(lead, earlierAttempt);
      } catch (error) {
        console.error("FBN send stopped at the last check:", error instanceof Error ? error.message : "unknown error");
        await recordSendUnsure(lead.file_number, "The Do not mail list could not be checked, so nothing was sent. It is checked again before any retry.").catch(() => {});
        result.unsure += 1;
        result.problem = "Sending stopped: the Do not mail list could not be checked. Nothing more was sent.";
        break;
      }
      if (stopped) {
        result.blocked += 1;
        continue;
      }
      const postcard = await createPostcard({
        to,
        from,
        frontTemplateId: settings.front_template_id ?? "",
        backTemplateId: settings.back_template_id ?? "",
        mergeVariables: { business_name: to.name ?? "", first_name: lead.first_name ?? "" },
        idempotencyKey: `sde-fbn-${mode}-${lead.file_number}`,
        description: `FBN lead ${lead.file_number}`,
        metadata: { fbn_file_number: lead.file_number },
      });
      await recordSent(lead.file_number, {
        postcardId: postcard.id,
        url: postcard.url,
        expectedDeliveryDate: postcard.expectedDeliveryDate,
        costCents: settings.postcard_cost_cents ?? 0,
      });
      result.sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      if (error instanceof LobError && error.definite) {
        await recordSendFailed(lead.file_number, message);
        result.failed += 1;
      } else {
        await recordSendUnsure(lead.file_number, `${message}. It will be retried with the same key, so it cannot be mailed twice.`);
        result.unsure += 1;
      }
    }
  }
  if (result.stoppedBy) await alertOwnerByText(`FBN leads: the ${result.stoppedBy === "daily" ? "daily postcard" : "monthly spend"} cap was reached. ${result.waiting} approved postcard(s) are waiting. ${siteUrl()}/admin/leads`);
  return result;
}
