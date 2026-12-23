import Link from "next/link";
import { Check, Circle, Minus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ACTIVE_DEPARTMENTS, DEPARTMENT_LABELS, WAITING_TEXT, type Check as JobCheck, type JobView, type ProductionSettings, type StaffOption } from "@/domain/production";

import { ORDER_LABELS, ORDER_TONES, orderRef } from "@/domain/digitizing";
import type { OfficeOrder } from "@/server/digitizing-db";

import { createOrderAction } from "../../digitizing/actions";
import { Pill, assigneeText } from "../../production-ui";
import { confirmJobAction, jobMarkAction } from "../../today/actions";

const NOTICES: Record<string, { text: string; good: boolean }> = {
  confirmed: { text: "Department and person saved.", good: true },
  marked: { text: "Checklist updated.", good: true },
  invalid: { text: "That didn't save. The job may be done already; reload and try again.", good: false },
};

const PHASE: Record<JobView["phase"], { label: string; tone: "good" | "notice" | "info" }> = {
  ready: { label: "Ready to run", tone: "good" },
  running: { label: "Running", tone: "info" },
  done: { label: "Done", tone: "good" },
  waiting: { label: "Waiting", tone: "notice" },
};

const selectClass = "h-10 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-sm text-foreground";

/**
 * The job an approved or paid quote became: its department and person, confirmed with one click, and the
 * ready-to-run checklist. Paid comes from the payment; the DST from the Files section; the rest is marked here.
 */
export function ProductionSection({
  job,
  settings,
  staff,
  digitizing,
  ownGarments,
  notice,
}: {
  job: JobView;
  settings: ProductionSettings;
  staff: StaffOption[];
  /** The digitizing orders for this quote. */
  digitizing: OfficeOrder[];
  ownGarments: boolean;
  notice?: string;
}) {
  const back = `/admin/quotes/${job.quoteId}#production`;
  const message = notice ? NOTICES[notice] : undefined;
  const locked = job.phase === "done";
  const departments = job.department !== null && !ACTIVE_DEPARTMENTS.includes(job.department) ? [...ACTIVE_DEPARTMENTS, job.department] : ACTIVE_DEPARTMENTS;
  const phase = PHASE[job.phase];
  return (
    <section id="production" aria-labelledby="production-heading" className="rounded-xl border border-line-strong bg-raised/30 p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="production-heading" className="text-lg font-semibold">
          Production <span className="text-sm font-normal text-slate">· job #{job.ref}</span>
        </h2>
        <Pill tone={phase.tone}>{phase.label}</Pill>
      </div>
      {message ? (
        <p role={message.good ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${message.good ? "text-lime" : "text-danger"}`}>
          {message.text}
        </p>
      ) : null}

      {locked ? (
        <p className="mt-3 text-sm">
          {job.department ? DEPARTMENT_LABELS[job.department] : "No department"} · {assigneeText(job)}
        </p>
      ) : (
        <form action={confirmJobAction} className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <input type="hidden" name="jobId" value={job.id} />
          <input type="hidden" name="back" value={back} />
          <label className="flex flex-col gap-1.5 text-sm text-slate">
            Department
            <select name="department" defaultValue={job.department ?? ""} required className={selectClass}>
              {job.department === null ? (
                <option value="" disabled>
                  Pick one
                </option>
              ) : null}
              {departments.map((department) => (
                <option key={department} value={department}>
                  {DEPARTMENT_LABELS[department]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm text-slate">
            Person
            <select name="assigneeId" defaultValue={job.assigneeId ?? ""} className={selectClass}>
              <option value="">Nobody yet</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="md" variant={job.confirmed ? "secondary" : "default"}>
            {job.confirmed ? "Save" : "Confirm"}
          </Button>
          <p className="text-sm text-slate sm:col-span-3">
            {job.confirmed ? "Confirmed. Change and save to move the job." : "Suggested from the quote's decoration method. Check it and confirm."}
          </p>
        </form>
      )}

      <h3 className="mt-5 text-sm font-semibold">Ready to run when all of these are done</h3>
      <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-charcoal">
        {job.checks.map((check) => (
          <CheckRow key={check.key} check={check} job={job} back={back} locked={locked} ownGarments={ownGarments} settings={settings} />
        ))}
      </ul>
      {job.department === "embroidery" ? <DigitizingOrders quoteId={job.quoteId} orders={digitizing} /> : null}
    </section>
  );
}

/** The quote's logos at the digitizer, and a way to start another one (a second logo, or before the job is paid). */
function DigitizingOrders({ quoteId, orders }: { quoteId: string; orders: OfficeOrder[] }) {
  return (
    <>
      <h3 className="mt-5 text-sm font-semibold">Digitizing</h3>
      {orders.length > 0 ? (
        <ul className="mt-2 divide-y divide-line rounded-lg border border-line bg-charcoal">
          {orders.map((order) => (
            <li key={order.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <Link href={`/admin/digitizing/${order.id}`} className="min-w-0 text-sm font-medium break-words hover:underline">
                {order.title} <span className="text-slate">· {orderRef(order.number)}</span>
              </Link>
              <Pill tone={ORDER_TONES[order.status]}>{ORDER_LABELS[order.status]}</Pill>
            </li>
          ))}
        </ul>
      ) : null}
      <form action={createOrderAction} className="mt-3">
        <input type="hidden" name="quoteId" value={quoteId} />
        <Button type="submit" size="sm" variant="outline">
          {orders.length > 0 ? "Add another logo" : "Start a digitizing order"}
        </Button>
      </form>
    </>
  );
}

function CheckRow({
  check,
  job,
  back,
  locked,
  ownGarments,
  settings,
}: {
  check: JobCheck;
  job: JobView;
  back: string;
  locked: boolean;
  ownGarments: boolean;
  settings: ProductionSettings;
}) {
  const Icon = check.state === "done" ? Check : check.state === "not-needed" ? Minus : Circle;
  const detail =
    check.state === "done"
      ? check.key === "digitized"
        ? "DST attached in Files, nothing left at the digitizer"
        : "Done"
      : check.state === "not-needed"
        ? check.key === "digitized"
          ? "Only embroidery needs a DST"
          : settings.embroideryProofRequired
            ? "Not needed"
            : "Not needed for embroidery (production settings)"
        : check.reason
          ? WAITING_TEXT[check.reason]
          : "Waiting";
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <Icon aria-hidden="true" className={`size-4 shrink-0 ${check.state === "done" ? "text-lime" : "text-slate"}`} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{check.label}</p>
        <p className="text-xs text-slate">{detail}</p>
      </div>
      {locked ? null : <CheckActions check={check} job={job} back={back} ownGarments={ownGarments} />}
    </li>
  );
}

function CheckActions({ check, job, back, ownGarments }: { check: JobCheck; job: JobView; back: string; ownGarments: boolean }) {
  if (check.key === "paid") return check.state === "done" ? null : <a href="#price" className="text-sm font-medium text-lime hover:underline">Record the payment under Price</a>;
  if (check.key === "digitized") return check.state === "waiting" ? <a href="#files" className="text-sm font-medium text-lime hover:underline">Upload the DST in Files</a> : null;
  if (check.key === "proof") return <Mark job={job} back={back} mark="proof-approved" on={check.state !== "done"} label={check.state === "done" ? "Undo" : "Mark approved"} />;
  // Garments: order (shop-supplied only), then receive.
  if (check.state === "done") return <Mark job={job} back={back} mark="garments-received" on={false} label="Undo" />;
  return (
    <div className="flex flex-wrap gap-2">
      {!ownGarments && check.reason === "garments-not-ordered" ? <Mark job={job} back={back} mark="garments-ordered" on label="Mark ordered" /> : null}
      {!ownGarments && check.reason === "garments-ordered" ? <Mark job={job} back={back} mark="garments-ordered" on={false} label="Not ordered" /> : null}
      <Mark job={job} back={back} mark="garments-received" on label="Mark received" />
    </div>
  );
}

function Mark({ job, back, mark, on, label }: { job: JobView; back: string; mark: string; on: boolean; label: string }) {
  return (
    <form action={jobMarkAction}>
      <input type="hidden" name="jobId" value={job.id} />
      <input type="hidden" name="back" value={back} />
      <input type="hidden" name="mark" value={mark} />
      <input type="hidden" name="on" value={on ? "yes" : "no"} />
      <Button type="submit" size="sm" variant={on ? "outline" : "ghost"}>
        {label}
      </Button>
    </form>
  );
}
