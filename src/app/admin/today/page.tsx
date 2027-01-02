import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Settings } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { businessToday } from "@/domain/pricing";
import {
  ACTIVE_DEPARTMENTS,
  DEPARTMENT_LABELS,
  NEED_TITLES,
  byDue,
  isDepartment,
  matchesFilter,
  needsYou,
  rowStatus,
  shortName,
  todayCounts,
  type Department,
  type Need,
  type JobView,
} from "@/domain/production";
import { requireAdmin } from "@/server/auth";
import { countQuotesByStatus } from "@/server/db";
import { listJobs } from "@/server/production-db";

import { AdminShell } from "../admin-shell";
import { DecoActions, DecoSheet, DecoStatus, type DecoTone } from "../deco/listing";
import { QuoteBars } from "../deco/quote-bars";
import { backOfficeView } from "../view";
import { Pill, assigneeText, departmentName, greeting, longToday, shortDay } from "../production-ui";

export const metadata: Metadata = { title: "Today" };

/** Rows in the Due next table. */
const DUE_LIMIT = 25;
/** Jobs listed under each Needs you card. */
const NEED_LIMIT = 4;

const NEED_HINTS: Record<Need["kind"], string> = {
  confirm: "New jobs with a suggested department and person",
  unpaid: "Approved, waiting on the customer's payment",
  garments: "Blanks to order before the job can run",
  digitize: "Embroidery logos not back from digitizing yet",
  proof: "Waiting on the customer's proof approval",
};

const cardClass = "rounded-xl border border-line bg-charcoal";

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ dept?: string }> }) {
  const user = await requireAdmin();
  const params = await searchParams;
  const department: Department | null = isDepartment(params.dept) && ACTIVE_DEPARTMENTS.includes(params.dept) ? params.dept : null;
  const today = businessToday();
  const [{ jobs }, quoteCounts] = await Promise.all([listJobs(), countQuotesByStatus()]);
  const counts = todayCounts(jobs, today);
  const open = jobs.filter((job) => job.phase !== "done").sort(byDue);
  const shown = open.filter((job) => matchesFilter(job, { department, person: null }));
  const needs = needsYou(jobs);
  const name = user.role === "owner" ? null : user.name.split(/\s+/)[0];

  // The DecoNetwork-style view: the same numbers and lists, laid out like Business Hub's Dashboard.
  if ((await backOfficeView()) === "deco") {
    const stats = [
      { label: "Quotes out", value: quoteCounts.approved, note: `${quoteCounts["awaiting-approval"]} awaiting approval`, href: "/admin?status=approved", danger: false },
      { label: "Open jobs", value: counts.openJobs, note: "Approved or paid, not done", href: null, danger: false },
      { label: "Overdue", value: counts.overdue, note: counts.overdue > 0 ? "Past their needed-by date" : "Nothing late", href: null, danger: counts.overdue > 0 },
      { label: "Ready to run", value: counts.ready, note: counts.running > 0 ? `${counts.running} running now` : "All four checks done", href: null, danger: false },
      { label: "Waiting", value: counts.waiting, note: "On payment, garments, logo or proof", href: null, danger: false },
    ];
    return (
      <AdminShell active="today">
        <div className="flex flex-col gap-4 p-4">
          <div className="deco-sheet flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <h1 className="text-lg font-semibold">
              {greeting()}
              {name ? `, ${name}` : ""} <span className="text-base font-normal text-slate">· {longToday()}</span>
            </h1>
            <div className="flex flex-wrap gap-3">
              {user.role === "owner" ? (
                <Link href="/admin/today/settings" className="deco-link inline-flex min-h-10 items-center gap-1.5">
                  <Settings aria-hidden="true" className="size-4" />
                  Production settings
                </Link>
              ) : null}
              <Link href="/admin/floor" className="deco-button">
                Open the floor board
              </Link>
            </div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_26rem]">
            <section aria-label="Counts" className="deco-sheet grid grid-cols-2 gap-4 p-5 sm:grid-cols-3 lg:grid-cols-5">
              {stats.map((stat) => {
                const body = (
                  <>
                    <span className="deco-stat-label block">{stat.label}</span>
                    <span className="deco-stat-value block">{stat.value}</span>
                    <span className={`block text-sm ${stat.danger ? "font-semibold text-danger" : "text-slate"}`}>{stat.note}</span>
                  </>
                );
                return (
                  <div key={stat.label} className="text-center">
                    {stat.href ? (
                      <Link href={stat.href} className="block hover:underline">
                        {body}
                      </Link>
                    ) : (
                      body
                    )}
                  </div>
                );
              })}
            </section>
            <section aria-labelledby="deco-current-quotes" className="deco-sheet p-5">
              <h2 id="deco-current-quotes" className="mb-4 text-center font-semibold">
                Current quotes
              </h2>
              <QuoteBars counts={quoteCounts} />
            </section>
          </div>

          <div className="deco-page p-0">
            <section aria-labelledby="deco-due-heading" className="deco-sheet min-w-0">
              <div className="flex flex-wrap items-center gap-3 px-4 py-3">
                <h2 id="deco-due-heading" className="flex-1 font-semibold">
                  Due next
                </h2>
                <nav aria-label="Filter by department">
                  <ul className="deco-tabs">
                    {[{ key: null, label: "All" }, ...ACTIVE_DEPARTMENTS.map((option) => ({ key: option, label: DEPARTMENT_LABELS[option] }))].map((option) => (
                      <li key={option.key ?? "all"}>
                        <Link href={option.key ? `/admin/today?dept=${option.key}` : "/admin/today"} aria-current={department === option.key ? "page" : undefined} className="deco-tab min-h-9 border-b">
                          {option.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </nav>
              </div>
              <DecoSheet label="Due next table" className="relative">
                <table className="deco-table min-w-[44rem] border-t border-line">
                  <caption className="sr-only">Open jobs, soonest due first</caption>
                  <thead>
                    <tr>
                      <th scope="col">Order</th>
                      <th scope="col">Customer</th>
                      <th scope="col">Dept</th>
                      <th scope="col">Assigned</th>
                      <th scope="col">Status</th>
                      <th scope="col">Due</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center">
                          {open.length === 0 ? "No open jobs. An approved quote shows up here as a job." : "No open jobs in this department."}
                        </td>
                      </tr>
                    ) : (
                      shown.slice(0, DUE_LIMIT).map((job) => {
                        const status = rowStatus(job, today);
                        const tone: DecoTone = status.tone === "danger" ? "red" : status.tone === "good" ? "green" : status.tone === "info" ? "blue" : "yellow";
                        return (
                          <tr key={job.id}>
                            <td className="whitespace-nowrap tabular-nums">
                              <Link href={`/admin/quotes/${job.quoteId}#production`} className="deco-link">
                                #{job.ref}
                              </Link>
                            </td>
                            <td>
                              <p>{job.customer}</p>
                              <p className="text-sm text-slate">{job.title}</p>
                            </td>
                            <td>{departmentName(job)}</td>
                            <td className={job.confirmed ? "" : "text-slate"}>{assigneeText(job)}</td>
                            <td>
                              <DecoStatus tone={tone}>{status.label}</DecoStatus>
                            </td>
                            <td className={`whitespace-nowrap ${status.tone === "danger" ? "font-semibold text-danger" : ""}`}>{shortDay(job.due)}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </DecoSheet>
              {shown.length > DUE_LIMIT ? <p className="deco-footer">Showing the {DUE_LIMIT} soonest of {shown.length}.</p> : null}
            </section>
            <div className="deco-side-col flex flex-col gap-4">
              {needs.length === 0 ? (
                <DecoActions title="Needs you">
                  <p>Nothing waiting on the office.</p>
                </DecoActions>
              ) : (
                needs.map((need) => (
                  <DecoActions key={need.kind} title={`${NEED_TITLES[need.kind]} (${need.jobs.length})`}>
                    <p className="text-sm text-slate">{NEED_HINTS[need.kind]}</p>
                    <ul>
                      {need.jobs.slice(0, NEED_LIMIT).map((job) => (
                        <li key={job.id}>
                          <Link href={`/admin/quotes/${job.quoteId}#production`}>
                            {job.customer} <span className="text-slate">· #{job.ref}</span>
                          </Link>
                        </li>
                      ))}
                      {need.kind === "digitize" ? (
                        <li>
                          <Link href="/admin/digitizing" className="deco-link">
                            Open digitizing
                          </Link>
                        </li>
                      ) : null}
                    </ul>
                    {need.jobs.length > NEED_LIMIT ? <p className="text-xs text-slate">and {need.jobs.length - NEED_LIMIT} more</p> : null}
                  </DecoActions>
                ))
              )}
              <FloorNow jobs={open} />
            </div>
          </div>
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell active="today">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-8 md:px-8 lg:py-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm text-slate">{longToday()}</p>
            <h1 className="mt-0.5 text-2xl font-semibold tracking-tight md:text-3xl">
              {greeting()}
              {name ? `, ${name}` : ""}
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            {user.role === "owner" ? (
              <Link href="/admin/today/settings" className={buttonVariants({ variant: "ghost", size: "md" })}>
                <Settings aria-hidden="true" />
                Production settings
              </Link>
            ) : null}
            <Link href="/admin/floor" className={buttonVariants({ variant: "outline", size: "md" })}>
              Open the floor board
            </Link>
          </div>
        </header>

        <section aria-label="Counts" className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <Count label="Quotes out" value={quoteCounts.approved} note={`${quoteCounts["awaiting-approval"]} awaiting approval`} href="/admin?status=approved" />
          <Count label="Open jobs" value={counts.openJobs} note="Approved or paid, not done" />
          <Count label="Overdue" value={counts.overdue} note={counts.overdue > 0 ? "Past their needed-by date" : "Nothing late"} danger={counts.overdue > 0} />
          <Count label="Ready to run" value={counts.ready} note={counts.running > 0 ? `${counts.running} running now` : "All four checks done"} />
          <Count label="Waiting" value={counts.waiting} note="On payment, garments, logo or proof" />
        </section>

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="due-heading" className={`${cardClass} min-w-0 overflow-hidden`}>
            <div className="flex flex-wrap items-center gap-3 px-5 py-4">
              <h2 id="due-heading" className="flex-1 text-lg font-semibold">
                Due next
              </h2>
              <nav aria-label="Filter by department" className="flex flex-wrap gap-1.5">
                <FilterLink href="/admin/today" current={department === null}>
                  All
                </FilterLink>
                {ACTIVE_DEPARTMENTS.map((option) => (
                  <FilterLink key={option} href={`/admin/today?dept=${option}`} current={department === option}>
                    {DEPARTMENT_LABELS[option]}
                  </FilterLink>
                ))}
              </nav>
            </div>
            {shown.length === 0 ? (
              <p className="border-t border-line px-5 py-10 text-center text-sm text-slate">
                {open.length === 0 ? "No open jobs. An approved quote shows up here as a job." : "No open jobs in this department."}
              </p>
            ) : (
              <div className="overflow-x-auto border-t border-line">
                <table className="w-full min-w-[44rem] text-left text-sm">
                  <caption className="sr-only">Open jobs, soonest due first</caption>
                  <thead className="bg-raised/40 text-xs font-semibold tracking-wide text-slate uppercase">
                    <tr>
                      <th scope="col" className="px-5 py-2.5">Order</th>
                      <th scope="col" className="px-3 py-2.5">Customer</th>
                      <th scope="col" className="px-3 py-2.5">Dept</th>
                      <th scope="col" className="px-3 py-2.5">Assigned</th>
                      <th scope="col" className="px-3 py-2.5">Status</th>
                      <th scope="col" className="px-5 py-2.5 text-right">Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {shown.slice(0, DUE_LIMIT).map((job) => (
                      <DueRow key={job.id} job={job} today={today} />
                    ))}
                  </tbody>
                </table>
                {shown.length > DUE_LIMIT ? <p className="border-t border-line px-5 py-3 text-sm text-slate">Showing the {DUE_LIMIT} soonest of {shown.length}.</p> : null}
              </div>
            )}
          </section>

          <aside aria-labelledby="needs-heading" className="flex min-w-0 flex-col gap-3">
            <h2 id="needs-heading" className="text-lg font-semibold">
              Needs you
            </h2>
            {needs.length === 0 ? <p className={`${cardClass} p-4 text-sm text-slate`}>Nothing waiting on the office.</p> : needs.map((need) => <NeedCard key={need.kind} need={need} />)}
            <FloorNow jobs={open} />
          </aside>
        </div>
      </div>
    </AdminShell>
  );
}

function Count({ label, value, note, href, danger = false }: { label: string; value: number; note: string; href?: string; danger?: boolean }) {
  const body = (
    <>
      <p className="text-sm font-medium text-slate">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums">{value}</p>
      <p className={`mt-0.5 text-sm ${danger ? "font-semibold text-danger" : "text-slate"}`}>{note}</p>
    </>
  );
  return href ? (
    <Link href={href} className={`${cardClass} block p-4 transition-colors hover:border-line-strong`}>
      {body}
    </Link>
  ) : (
    <div className={`${cardClass} p-4`}>{body}</div>
  );
}

function FilterLink({ href, current, children }: { href: string; current: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={`inline-flex min-h-9 items-center rounded-full px-3.5 text-sm font-medium ${current ? "bg-foreground text-ink" : "border border-line-strong text-foreground hover:bg-raised"}`}
    >
      {children}
    </Link>
  );
}

function DueRow({ job, today }: { job: JobView; today: string }) {
  const status = rowStatus(job, today);
  const href = `/admin/quotes/${job.quoteId}#production`;
  return (
    <tr>
      <th scope="row" className="px-5 py-3 font-semibold tabular-nums">
        <Link href={href} className="hover:underline">
          #{job.ref}
        </Link>
      </th>
      <td className="px-3 py-3">
        <p className="font-medium">{job.customer}</p>
        <p className="text-slate">{job.title}</p>
      </td>
      <td className="px-3 py-3">{departmentName(job)}</td>
      <td className={`px-3 py-3 ${job.confirmed ? "" : "text-slate"}`}>{assigneeText(job)}</td>
      <td className="px-3 py-3">
        <Pill tone={status.tone}>{status.label}</Pill>
      </td>
      <td className={`px-5 py-3 text-right whitespace-nowrap ${status.tone === "danger" ? "font-semibold text-danger" : ""}`}>{shortDay(job.due)}</td>
    </tr>
  );
}

function NeedCard({ need }: { need: Need }) {
  return (
    <section aria-label={NEED_TITLES[need.kind]} className={`${cardClass} p-4`}>
      <p className="flex items-baseline justify-between gap-3 font-semibold">
        {NEED_TITLES[need.kind]}
        <span className="rounded-full bg-raised px-2 py-0.5 text-xs tabular-nums">{need.jobs.length}</span>
      </p>
      <p className="mt-0.5 text-sm text-slate">{NEED_HINTS[need.kind]}</p>
      <ul className="mt-2 flex flex-col">
        {need.jobs.slice(0, NEED_LIMIT).map((job) => (
          <li key={job.id}>
            <Link href={`/admin/quotes/${job.quoteId}#production`} className="flex min-h-10 items-center justify-between gap-3 rounded-md text-sm hover:text-lime">
              <span className="min-w-0 truncate">
                {job.customer} <span className="text-slate">· #{job.ref}</span>
              </span>
              <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-slate" />
            </Link>
          </li>
        ))}
      </ul>
      {need.kind === "digitize" ? (
        <Link href="/admin/digitizing" className="mt-1 inline-flex min-h-9 items-center text-sm font-medium text-lime hover:underline">
          Open digitizing
        </Link>
      ) : null}
      {need.jobs.length > NEED_LIMIT ? <p className="text-xs text-slate">and {need.jobs.length - NEED_LIMIT} more</p> : null}
    </section>
  );
}

/** Ready and waiting jobs per person, so the office sees the floor at a glance. */
function FloorNow({ jobs }: { jobs: JobView[] }) {
  const people = new Map<string, { name: string; ready: number; waiting: number }>();
  for (const job of jobs) {
    const key = job.assigneeId ?? "none";
    const entry = people.get(key) ?? { name: job.assigneeName === null ? "Not assigned" : shortName(job.assigneeName), ready: 0, waiting: 0 };
    if (job.phase === "waiting") entry.waiting += 1;
    else entry.ready += 1;
    people.set(key, entry);
  }
  if (people.size === 0) return null;
  return (
    <section aria-labelledby="floor-now-heading" className="rounded-xl border border-line-strong bg-raised/40 p-4">
      <h3 id="floor-now-heading" className="text-sm font-medium text-slate">
        Floor right now
      </h3>
      <ul className="mt-3 flex flex-col gap-2 text-sm">
        {[...people.entries()].map(([key, person]) => (
          <li key={key} className="flex justify-between gap-3">
            <Link href={key === "none" ? "/admin/floor?person=none" : `/admin/floor?person=${key}`} className="hover:underline">
              {person.name}
            </Link>
            <span className="font-semibold tabular-nums">
              {person.ready} ready · {person.waiting} waiting
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
