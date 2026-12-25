"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { requireOwner } from "@/server/auth";
import { approveDay, getFbnSettings, markDoNotMail, saveFbnSettings, setLeadStatusByOwner } from "@/server/fbn-db";
import { runFbnLeads, sendApproved, sentSummary } from "@/server/fbn-leads";

const PAGE = "/admin/leads";
const FILE_NUMBER = z.string().regex(/^[A-Z0-9-]{4,40}$/);

function back(message: string, kind: "ok" | "problem" = "ok"): never {
  redirect(`${PAGE}?${new URLSearchParams({ [kind]: message.slice(0, 400) })}`);
}

/** Sends the approved leads. If the leads or the Do not mail list cannot be read, nothing is sent and the owner is told. */
async function sendOrStop(): Promise<Awaited<ReturnType<typeof sendApproved>>> {
  try {
    return await sendApproved();
  } catch (error) {
    console.error("FBN send stopped:", error instanceof Error ? error.message : "unknown error");
    back("Nothing was sent: the leads or the Do not mail list could not be read. See the server log.", "problem");
  }
}

/** Checks the mailbox for the county report now. Sends nothing unless Auto-send is on. */
export async function runLeadsNowAction(): Promise<void> {
  await requireOwner();
  let message: string;
  try {
    const result = await runFbnLeads("owner");
    message = `${result.added} new filing(s) added, ${result.picked} picked.${result.sent ? ` ${sentSummary(result.sent)}.` : ""}${result.note ? ` ${result.note}` : ""}`;
  } catch (error) {
    console.error("FBN leads run failed:", error instanceof Error ? error.message : "unknown error");
    message = "The run failed. Try again in a minute.";
  }
  back(message);
}

/** Approve & send: the ticked picked leads of one day are approved and sent; unticked ones are skipped. */
export async function approveAndSendAction(formData: FormData): Promise<void> {
  await requireOwner();
  const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(formData.get("day"));
  if (!day.success) back("That day could not be read.", "problem");
  const files = formData
    .getAll("approve")
    .map((value) => FILE_NUMBER.safeParse(value))
    .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
  const approved = await approveDay(day.data, files);
  const result = await sendOrStop();
  back(`${approved} approved. ${sentSummary(result)}.`, result.problem ? "problem" : "ok");
}

/** Sends approved leads still waiting (after a cap, or a send Lob did not confirm). */
export async function sendWaitingAction(): Promise<void> {
  await requireOwner();
  const result = await sendOrStop();
  back(`${sentSummary(result)}.`, result.problem ? "problem" : "ok");
}

const moveSchema = z.tuple([FILE_NUMBER, z.enum(["picked", "skipped", "do_not_mail"])]);

/** One row's buttons: Pick, Skip, Do not mail. Bound to the lead's file number and the new status. */
export async function moveLeadAction(fileNumber: unknown, status: unknown): Promise<void> {
  await requireOwner();
  const parsed = moveSchema.safeParse([fileNumber, status]);
  if (!parsed.success) back("That change could not be read.", "problem");
  const [file, to] = parsed.data;
  if (to === "do_not_mail") {
    const result = await markDoNotMail(file);
    if (!result.changed) back(`${file} is already on the Do not mail list, or can no longer be changed.`, "problem");
    const parts = [`${file}: its address is on the Do not mail list for good`];
    if (result.alsoBlocked > 0) parts.push(`${result.alsoBlocked} other filing(s) at the same address were marked Do not mail too`);
    if (result.mailed > 0) parts.push("a postcard already went to this address earlier");
    if (result.inFlight > 0) parts.push("a postcard to this address is being sent or was not confirmed by Lob. Check the Lob dashboard and cancel it there if it is listed");
    back(`${parts.join(". ")}.`, result.inFlight > 0 ? "problem" : "ok");
  }
  const changed = await setLeadStatusByOwner(file, to);
  back(changed ? `${file} updated.` : `${file} can no longer be changed.`, changed ? "ok" : "problem");
}

const optional = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\s+/g, " ").trim().slice(0, max))
    .transform((value) => (value === "" ? null : value));

const settingsSchema = z.object({
  auto_send: z.boolean(),
  daily_cap: z.coerce.number().int().min(0).max(500),
  monthly_cap_dollars: z.coerce.number().min(0).max(10000),
  postcard_cost_dollars: z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : Number(value)))
    .refine((value) => value === null || (Number.isFinite(value) && value > 0 && value < 20)),
  front_template_id: optional(64).refine((value) => value === null || /^tmpl_[A-Za-z0-9]{4,60}$/.test(value)),
  back_template_id: optional(64).refine((value) => value === null || /^tmpl_[A-Za-z0-9]{4,60}$/.test(value)),
  from_name: optional(40),
  from_company: optional(40),
  from_line1: optional(64),
  from_line2: optional(64),
  from_city: optional(64),
  from_state: optional(2).refine((value) => value === null || /^[A-Z]{2}$/.test(value)),
  from_zip: optional(10).refine((value) => value === null || /^\d{5}(-\d{4})?$/.test(value)),
});

export async function saveLeadSettingsAction(formData: FormData): Promise<void> {
  await requireOwner();
  const text = (name: string) => String(formData.get(name) ?? "");
  const parsed = settingsSchema.safeParse({
    auto_send: formData.get("auto_send") === "on",
    daily_cap: text("daily_cap"),
    monthly_cap_dollars: text("monthly_cap_dollars"),
    postcard_cost_dollars: text("postcard_cost_dollars"),
    front_template_id: text("front_template_id"),
    back_template_id: text("back_template_id"),
    from_name: text("from_name"),
    from_company: text("from_company"),
    from_line1: text("from_line1"),
    from_line2: text("from_line2"),
    from_city: text("from_city"),
    from_state: text("from_state").toUpperCase(),
    from_zip: text("from_zip"),
  });
  if (!parsed.success) back(`Settings not saved: check ${[...new Set(parsed.error.issues.map((issue) => String(issue.path[0]).replace(/_/g, " ")))].join(", ")}.`, "problem");
  const { monthly_cap_dollars, postcard_cost_dollars, ...rest } = parsed.data;
  await getFbnSettings();
  await saveFbnSettings({
    ...rest,
    monthly_cap_cents: Math.round(monthly_cap_dollars * 100),
    postcard_cost_cents: postcard_cost_dollars === null ? null : Math.round(postcard_cost_dollars * 100),
  });
  back("Settings saved.");
}
