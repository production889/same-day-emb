import Link from "next/link";
import { Download, LayoutDashboard } from "lucide-react";

import { ACTIVE_DEPARTMENTS, DEPARTMENT_LABELS, WAITING_TEXT, isOverdue, rowStatus, type Department, type JobView } from "@/domain/production";

import { finishJobAction, startJobAction } from "../floor/actions";
import { assigneeText, departmentName, shortDay } from "../production-ui";
import { DecoSheet, DecoActions, DecoFooter, DecoStatus, DecoTabs, type DecoTone } from "./listing";

const TABS = [
  { key: "ready", label: "Ready to run" },
  { key: "waiting", label: "Waiting on…" },
  { key: "all", label: "All open" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const FORM_ID = "deco-production-filters";

function toneOf(job: JobView, today: string): DecoTone {
  const status = rowStatus(job, today);
  return status.tone === "danger" ? "red" : status.tone === "good" ? "green" : status.tone === "info" ? "blue" : "yellow";
}

const inTab = (job: JobView, tab: TabKey) => (tab === "ready" ? job.phase === "ready" || job.phase === "running" : tab === "waiting" ? job.phase === "waiting" : true);

/**
 * The production floor laid out like Business Hub's Production listing: tabs with counts, a filter row for
 * department and person, one row per job with the floor's own Start job / Done buttons and DST download, and a
 * panel on the right. The jobs, filters, buttons and their checks are the standard floor's.
 */
export function DecoProductionListing({
  jobs,
  today,
  tabKey,
  department,
  person,
  staff,
  finished,
  notice,
  showToday,
}: {
  /** The open jobs after the department and person filters, soonest due first. */
  jobs: readonly JobView[];
  today: string;
  tabKey: string | undefined;
  department: Department | null;
  person: string | null;
  staff: ReadonlyArray<{ id: string; name: string }>;
  finished: number;
  notice: { text: string; good: boolean } | undefined;
  /** Whether the person can open the Today page (the office). */
  showToday: boolean;
}) {
  const tab: TabKey = TABS.find((entry) => entry.key === tabKey)?.key ?? "ready";
  const params = (changes: { tab?: TabKey }) => {
    const next = new URLSearchParams();
    if (department) next.set("dept", department);
    next.set("person", person ?? "all");
    next.set("tab", changes.tab ?? tab);
    return `/admin/floor?${next.toString()}`;
  };
  const back = params({});
  const shown = jobs.filter((job) => inTab(job, tab));

  return (
    <div className="deco-page">
      <div className="min-w-0">
        <h1 className="sr-only">Production floor</h1>
        {notice ? (
          <p role={notice.good ? "status" : "alert"} className={`mb-3 border px-4 py-2.5 font-medium ${notice.good ? "border-green-700/40 bg-green-50 text-green-900" : "border-danger/60 bg-red-50 text-danger"}`}>
            {notice.text}
          </p>
        ) : null}
        <DecoTabs label="Production" current={tab} tabs={TABS.map((entry) => ({ key: entry.key, label: entry.label, href: params({ tab: entry.key }), count: jobs.filter((job) => inTab(job, entry.key)).length }))} />
        <form id={FORM_ID} method="get" action="/admin/floor" aria-label="Filter jobs">
          <input type="hidden" name="tab" value={tab} />
        </form>
        <DecoSheet label="Jobs table">
          <table className="deco-table min-w-[54rem]">
            <caption className="sr-only">Jobs, soonest due first</caption>
            <thead>
              <tr>
                <th scope="col">Order #</th>
                <th scope="col">Customer</th>
                <th scope="col">Ordered product</th>
                <th scope="col">Department</th>
                <th scope="col">Production assign</th>
                <th scope="col">Status</th>
                <th scope="col">Due</th>
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
              <tr className="deco-filter-row">
                <th colSpan={3} />
                <th>
                  <label>
                    <span className="sr-only">Department</span>
                    <select name="dept" form={FORM_ID} defaultValue={department ?? ""} className="deco-input">
                      <option value="">All</option>
                      {ACTIVE_DEPARTMENTS.map((option) => (
                        <option key={option} value={option}>
                          {DEPARTMENT_LABELS[option]}
                        </option>
                      ))}
                    </select>
                  </label>
                </th>
                <th>
                  <label>
                    <span className="sr-only">Person</span>
                    <select name="person" form={FORM_ID} defaultValue={person ?? "all"} className="deco-input">
                      <option value="all">Everyone</option>
                      {staff.map((option) => (
                        <option key={option.id} value={option.id}>
                          {option.name}
                        </option>
                      ))}
                      <option value="none">Nobody assigned</option>
                    </select>
                  </label>
                </th>
                <th colSpan={2} />
                <th>
                  <button type="submit" form={FORM_ID} className="deco-button w-full justify-center">
                    Search
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center">
                    {tab === "waiting" ? "Nothing is waiting." : tab === "ready" ? "Nothing is ready to run yet." : "No open jobs."}
                  </td>
                </tr>
              ) : (
                shown.map((job) => <JobRow key={job.id} job={job} today={today} back={back} showToday={showToday} />)
              )}
            </tbody>
          </table>
          <DecoFooter shown={shown.length} total={jobs.length} noun="jobs" />
        </DecoSheet>
      </div>
      <div className="deco-side-col flex flex-col gap-4">
        <DecoActions title="Actions">
          <p>
            Done today: <strong className="tabular-nums">{finished}</strong>
          </p>
          {showToday ? (
            <ul>
              <li>
                <Link href="/admin/today">
                  <LayoutDashboard aria-hidden="true" className="size-4 text-slate" />
                  Today
                </Link>
              </li>
            </ul>
          ) : null}
        </DecoActions>
        <DecoActions title="Jobs not in production">
          <p>{jobs.filter((job) => job.phase === "waiting").length} waiting on payment, garments, logo or proof</p>
        </DecoActions>
      </div>
    </div>
  );
}

function JobRow({ job, today, back, showToday }: { job: JobView; today: string; back: string; showToday: boolean }) {
  const running = job.phase === "running";
  const ready = job.phase === "ready" || running;
  const hasDst = job.checks.some((check) => check.key === "digitized" && check.state === "done");
  const status = rowStatus(job, today);
  const late = isOverdue(job, today);
  return (
    <tr>
      <td className="whitespace-nowrap tabular-nums">
        {/* The quote page is office-only; production staff see the reference without a link. */}
        {showToday ? (
          <Link href={`/admin/quotes/${job.quoteId}#production`} className="deco-link">
            #{job.ref}
          </Link>
        ) : (
          `#${job.ref}`
        )}
      </td>
      <td>{job.customer}</td>
      <td>
        <p className="font-medium">{job.title}</p>
        {!ready ? (
          <ul aria-label="Waiting on" className="text-sm text-slate">
            {job.waiting.length === 0 ? <li>The office hasn&apos;t picked a department yet</li> : job.waiting.map((reason) => <li key={reason}>{WAITING_TEXT[reason]}</li>)}
          </ul>
        ) : null}
      </td>
      <td>{departmentName(job)}</td>
      <td className={job.confirmed ? "" : "text-slate"}>{assigneeText(job)}</td>
      <td>
        <DecoStatus tone={toneOf(job, today)}>{status.label}</DecoStatus>
      </td>
      <td className={`whitespace-nowrap ${late ? "font-semibold text-danger" : ""}`}>{shortDay(job.due)}</td>
      <td>
        {ready ? (
          <div className="flex flex-col gap-1.5">
            <form action={running ? finishJobAction : startJobAction}>
              <input type="hidden" name="jobId" value={job.id} />
              <input type="hidden" name="back" value={back} />
              <button type="submit" className="deco-button w-full justify-center">
                {running ? "Done" : "Start job"}
                <span className="sr-only"> for {job.customer}</span>
              </button>
            </form>
            {hasDst ? (
              <a href={`/admin/floor/dst/${job.id}`} className="deco-link inline-flex items-center gap-1.5 text-sm">
                <Download aria-hidden="true" className="size-4" />
                Open DST
              </a>
            ) : null}
          </div>
        ) : null}
      </td>
    </tr>
  );
}
