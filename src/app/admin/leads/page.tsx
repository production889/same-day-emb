import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LeadStatus } from "@/domain/fbn";
import { requireOwner } from "@/server/auth";
import { getFbnSettings, listRecentLeads, sendTotals, type LeadRow } from "@/server/fbn-db";
import { leadsReadiness, settingsProblems } from "@/server/fbn-leads";
import { lobMode } from "@/server/lob";

import { AdminShell } from "../admin-shell";
import { calendarDay, money, timestamp } from "../format";
import { approveAndSendAction, moveLeadAction, runLeadsNowAction, saveLeadSettingsAction, sendWaitingAction } from "./actions";
import { WorkingButton } from "./working-button";

export const metadata: Metadata = { title: "Leads" };
// A run reads the mailbox and may ask the AI to sort names; sending makes two Lob requests per postcard.
export const maxDuration = 120;

const DAYS_SHOWN = 14;
const cardClass = "rounded-2xl border border-line bg-charcoal p-6";
const fieldClass = "h-10";

const STATUS_LABELS: Record<LeadStatus, string> = {
  new: "Not sorted",
  picked: "Picked",
  skipped: "Skipped",
  approved: "Approved",
  mailed: "Mailed",
  failed: "Failed",
  do_not_mail: "Do not mail",
};

const STATUS_CLASSES: Record<LeadStatus, string> = {
  new: "bg-notice/15 text-notice",
  picked: "bg-lime/15 text-lime",
  skipped: "bg-raised text-slate",
  approved: "bg-notice/15 text-notice",
  mailed: "bg-lime/15 text-lime",
  failed: "bg-danger/15 text-danger",
  do_not_mail: "bg-danger/15 text-danger",
};

function StatusBadge({ status }: { status: LeadStatus }) {
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_CLASSES[status]}`}>{STATUS_LABELS[status]}</span>;
}

const ownerLine = (lead: LeadRow) =>
  lead.owners.length === 0 ? "Not given" : `${lead.owners.map((owner) => owner.name).join("; ")}${lead.first_name ? ` (card says ${lead.first_name})` : ""}`;

const addressLine = (lead: LeadRow) => `${lead.street}, ${lead.city} ${lead.zip}`;

/** Buttons for one lead. Each calls moveLeadAction with the lead and the new status. */
function MoveButtons({ lead }: { lead: LeadRow }) {
  const moves: Array<{ to: "picked" | "skipped" | "do_not_mail"; label: string }> = [];
  if (!lead.address_suppressed && (lead.status === "new" || lead.status === "skipped" || lead.status === "failed")) moves.push({ to: "picked", label: "Pick" });
  if (lead.status === "new" || lead.status === "failed") moves.push({ to: "skipped", label: "Skip" });
  // Do not mail blocks the whole street address, so it is offered on sent leads too (for a business that asks
  // for no more mail), until the address is on the list.
  if (lead.status !== "do_not_mail" && !lead.address_suppressed) moves.push({ to: "do_not_mail", label: "Do not mail" });
  if (lead.address_suppressed && lead.status !== "do_not_mail") return <p className="text-sm font-semibold text-danger">Address on Do not mail list</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {moves.map((move) => (
        <Button
          key={move.to}
          type="submit"
          size="sm"
          variant={move.to === "do_not_mail" ? "destructive" : "outline"}
          formAction={moveLeadAction.bind(null, lead.file_number, move.to)}
        >
          {move.label}
        </Button>
      ))}
    </div>
  );
}

function SentDetails({ lead }: { lead: LeadRow }) {
  if (lead.lob_postcard_id === null) return lead.send_error ? <p className="mt-1 text-sm text-danger">{lead.send_error}</p> : null;
  return (
    <p className="mt-1 text-sm text-slate">
      {lead.send_mode === "test" ? <strong className="text-notice">TEST · </strong> : null}
      Lob {lead.lob_postcard_id} · {money((lead.cost_cents ?? 0) / 100)} · arrives about {calendarDay(lead.expected_delivery_date)}
      {lead.lob_url ? (
        <>
          {" · "}
          <a href={lead.lob_url} target="_blank" rel="noopener noreferrer" className="font-semibold text-lime hover:underline">
            Proof
          </a>
        </>
      ) : null}
    </p>
  );
}

function DaySection({ day, leads }: { day: string; leads: LeadRow[] }) {
  const picked = leads.filter((lead) => lead.status === "picked");
  const done = leads.filter((lead) => lead.status === "approved" || lead.status === "mailed" || lead.status === "failed");
  const rest = leads.filter((lead) => lead.status === "new" || lead.status === "skipped" || lead.status === "do_not_mail");
  return (
    <section aria-labelledby={`day-${day}`} className={`${cardClass} mt-6`}>
      <h2 id={`day-${day}`} className="text-lg font-semibold">
        Filed {calendarDay(day)}
        <span className="font-normal text-slate">
          {" "}
          · {leads.length} filing{leads.length === 1 ? "" : "s"} · {picked.length} picked
        </span>
      </h2>

      <form action={approveAndSendAction} className="mt-4">
        <input type="hidden" name="day" value={day} />
        {picked.length === 0 ? (
          <p className="text-slate">No picked leads waiting for this day.</p>
        ) : (
          <>
            <p className="text-sm text-slate">Untick any you don&apos;t want. Unticked leads are skipped when you press Approve &amp; send.</p>
            <ul className="mt-3 flex flex-col gap-3">
              {picked.map((lead) => (
                <li key={lead.file_number} className="flex flex-wrap items-start gap-3 rounded-xl border border-line p-4">
                  <input type="checkbox" name="approve" value={lead.file_number} defaultChecked className="mt-1.5 size-4" aria-label={`Mail ${lead.business_names[0]}`} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{lead.business_names.join(" / ")}</p>
                    <p className="text-sm text-slate">{addressLine(lead)}</p>
                    <p className="text-sm text-slate">Owner: {ownerLine(lead)}</p>
                    <p className="text-sm">Why: {lead.reason}</p>
                  </div>
                  <MoveButtons lead={lead} />
                </li>
              ))}
            </ul>
            <div className="mt-4">
              <WorkingButton label="Approve & send" working="Sending postcards…" />
            </div>
          </>
        )}

        {done.length > 0 ? (
          <>
            <h3 className="mt-6 text-sm font-semibold tracking-wider text-slate uppercase">Approved and sent</h3>
            <ul className="mt-2 flex flex-col gap-2">
              {done.map((lead) => (
                <li key={lead.file_number} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {lead.business_names[0]} <StatusBadge status={lead.status} />
                    </p>
                    <p className="text-sm text-slate">{addressLine(lead)}</p>
                    <SentDetails lead={lead} />
                  </div>
                  <MoveButtons lead={lead} />
                </li>
              ))}
            </ul>
          </>
        ) : null}

        {rest.length > 0 ? (
          <details className="mt-6">
            <summary className="cursor-pointer text-sm font-semibold text-slate">Skipped and not sorted ({rest.length})</summary>
            <ul className="mt-2 flex flex-col gap-2">
              {rest.map((lead) => (
                <li key={lead.file_number} className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-line p-4">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">
                      {lead.business_names.join(" / ")} <StatusBadge status={lead.status} />
                    </p>
                    <p className="text-sm text-slate">
                      {addressLine(lead)} · Owner: {ownerLine(lead)}
                    </p>
                    <p className="text-sm">Why: {lead.reason}</p>
                  </div>
                  <MoveButtons lead={lead} />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </form>
    </section>
  );
}

function Field({ label, name, value, hint, ...rest }: { label: string; name: string; value: string | number | null; hint?: string } & Omit<React.ComponentProps<"input">, "value" | "name">) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium">
      {label}
      <Input name={name} defaultValue={value ?? ""} className={fieldClass} {...rest} />
      {hint ? <span className="text-xs font-normal text-slate">{hint}</span> : null}
    </label>
  );
}

export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ ok?: string; problem?: string }> }) {
  await requireOwner();
  const { ok, problem } = await searchParams;
  const mode = lobMode();
  const [leads, settings, totals] = await Promise.all([listRecentLeads(DAYS_SHOWN), getFbnSettings(), mode ? sendTotals(mode) : Promise.resolve(null)]);
  const readiness = leadsReadiness();
  const settingsMissing = settingsProblems(settings);
  const waiting = leads.filter((lead) => lead.status === "approved").length;
  const days = [...new Set(leads.map((lead) => lead.recording_date ?? lead.created_at.slice(0, 10)))];

  return (
    <AdminShell active="leads">
      <div className="mx-auto max-w-5xl px-5 py-12 md:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="display-type text-title">Leads</h1>
            <p className="mt-2 max-w-2xl text-slate">
              New businesses from San Bernardino County&apos;s daily filing report. Nothing is mailed until you press Approve &amp; send
              {settings.auto_send ? ", except that Auto-send is on" : ""}. Businesses are never texted, emailed or called.
            </p>
            <p className="mt-2 text-sm font-semibold">
              Lob:{" "}
              {mode === "test" ? (
                <span className="text-notice">TEST mode. Postcards are never printed or mailed.</span>
              ) : mode === "live" ? (
                <span className="text-danger">LIVE. Postcards are printed and mailed.</span>
              ) : (
                <span className="text-slate">not set up</span>
              )}
            </p>
          </div>
          <form action={runLeadsNowAction}>
            <WorkingButton label="Check for today's report" working="Checking…" />
          </form>
        </div>

        {ok ? (
          <p role="status" className="mt-6 rounded-lg border border-line-strong px-4 py-3">
            {ok}
          </p>
        ) : null}
        {problem ? (
          <p role="alert" className="mt-6 rounded-lg border border-danger px-4 py-3 text-danger">
            {problem}
          </p>
        ) : null}

        <section aria-label="Status" className={`${cardClass} mt-8 text-sm`}>
          <p>Last run: {settings.last_run_at ? `${timestamp(settings.last_run_at)}: ${settings.last_result ?? ""}` : "never"}</p>
          {totals ? (
            <p className="mt-1">
              This {mode === "test" ? "test " : ""}month: {totals.countedThisMonth} postcard(s), {money(totals.spentThisMonthCents / 100)} of {money(settings.monthly_cap_cents / 100)}. Today:{" "}
              {totals.sentToday} of {settings.daily_cap}.
            </p>
          ) : null}
          {readiness.missing.length > 0 ? <p className="mt-1 text-notice">Not set up yet: {readiness.missing.join("; ")}.</p> : null}
          {settingsMissing.length > 0 ? <p className="mt-1 text-notice">Before sending, fill in below: {settingsMissing.join(", ")}.</p> : null}
          {waiting > 0 ? (
            <form action={sendWaitingAction} className="mt-3">
              <WorkingButton label={`Send ${waiting} approved postcard(s) still waiting`} working="Sending…" />
            </form>
          ) : null}
        </section>

        {days.length === 0 ? <p className="mt-8 text-slate">No filings in the last {DAYS_SHOWN} days yet.</p> : null}
        {days.map((day) => (
          <DaySection key={day} day={day} leads={leads.filter((lead) => (lead.recording_date ?? lead.created_at.slice(0, 10)) === day)} />
        ))}

        <section aria-labelledby="settings-heading" className={`${cardClass} mt-8`}>
          <h2 id="settings-heading" className="text-lg font-semibold">
            Settings
          </h2>
          <form action={saveLeadSettingsAction} className="mt-4 grid gap-4 md:grid-cols-2">
            <label className="flex items-start gap-3 md:col-span-2">
              <input type="checkbox" name="auto_send" defaultChecked={settings.auto_send} className="mt-1 size-4" />
              <span>
                <span className="font-semibold">Auto-send</span>
                <span className="block text-sm text-slate">Off: nothing is mailed until you press Approve &amp; send. On: the daily run mails every picked lead by itself, within the caps.</span>
              </span>
            </label>
            <Field label="Daily cap (postcards)" name="daily_cap" value={settings.daily_cap} inputMode="numeric" />
            <Field label="Monthly spend cap ($)" name="monthly_cap_dollars" value={settings.monthly_cap_cents / 100} inputMode="decimal" />
            <Field
              label="Cost of one postcard ($)"
              name="postcard_cost_dollars"
              value={settings.postcard_cost_cents === null ? null : settings.postcard_cost_cents / 100}
              inputMode="decimal"
              hint="From your Lob plan. Lob does not report a price per postcard, so this is what the spend cap counts."
            />
            <div />
            <Field label="Front template ID" name="front_template_id" value={settings.front_template_id} placeholder="tmpl_..." hint="Merge variables: {{business_name}} and {{first_name}}" />
            <Field label="Back template ID" name="back_template_id" value={settings.back_template_id} placeholder="tmpl_..." />
            <Field label="Return name (40 characters at most)" name="from_name" value={settings.from_name} maxLength={40} />
            <Field label="Return company line (optional)" name="from_company" value={settings.from_company} maxLength={40} />
            <Field label="Return street" name="from_line1" value={settings.from_line1} maxLength={64} />
            <Field label="Suite or unit (optional)" name="from_line2" value={settings.from_line2} maxLength={64} />
            <Field label="City" name="from_city" value={settings.from_city} maxLength={64} />
            <div className="grid grid-cols-2 gap-4">
              <Field label="State" name="from_state" value={settings.from_state} maxLength={2} />
              <Field label="ZIP" name="from_zip" value={settings.from_zip} maxLength={10} inputMode="numeric" />
            </div>
            <div className="md:col-span-2">
              <Button type="submit" size="md">
                Save settings
              </Button>
            </div>
          </form>
        </section>
      </div>
    </AdminShell>
  );
}
