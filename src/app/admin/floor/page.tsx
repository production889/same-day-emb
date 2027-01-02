import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Check, CircleAlert, CreditCard, Download, PenTool, Shirt } from "lucide-react";

import { businessToday } from "@/domain/pricing";
import {
  ACTIVE_DEPARTMENTS,
  BLOCKER_LABELS,
  BLOCKERS,
  DEPARTMENT_LABELS,
  WAITING_TEXT,
  blockerCounts,
  byDue,
  isBlocker,
  isDepartment,
  isOverdue,
  matchesBlocker,
  matchesFilter,
  type Blocker,
  type Department,
  type JobFilter,
  type JobView,
  type WaitingReason,
} from "@/domain/production";
import { requireStaff } from "@/server/auth";
import { doneToday, listAssignableStaff, listJobs } from "@/server/production-db";

import { LiveRefresh } from "../texts/live-refresh";
import { departmentName, longToday, shortDay } from "../production-ui";
import { finishJobAction, startJobAction } from "./actions";

export const metadata: Metadata = { title: "Production floor" };

const NOTICES: Record<string, { text: string; good: boolean }> = {
  started: { text: "Started. It moves to Done when you finish.", good: true },
  done: { text: "Marked done.", good: true },
  "not-ready": { text: "That job isn't ready to run any more. Check what it's waiting on.", good: false },
  "not-started": { text: "Start the job before marking it done.", good: false },
  "not-yours": { text: "That job is assigned to someone else. Ask the office to move it.", good: false },
  "not-found": { text: "That job isn't open any more.", good: false },
};

const NOTHING_WAITING_ON: Record<Blocker, string> = {
  payment: "Nothing is waiting on payment.",
  garments: "Nothing is waiting on garments.",
  artwork: "Nothing is waiting on artwork or a proof.",
};

const REASON_ICONS: Record<WaitingReason, typeof Shirt> = {
  unpaid: CreditCard,
  "garments-not-ordered": Shirt,
  "garments-ordered": Shirt,
  "customer-garments": Shirt,
  "digitize-after-payment": PenTool,
  "needs-dst": PenTool,
  proof: CircleAlert,
};

/**
 * The shop-floor tablet: jobs ready to run and jobs waiting on something, soonest due first. Anyone signed
 * in can open it, production staff included; it shows no prices. Production staff see their own jobs first.
 */
export default async function FloorPage({ searchParams }: { searchParams: Promise<{ dept?: string; person?: string; blocker?: string; notice?: string }> }) {
  const user = await requireStaff();
  const params = await searchParams;
  const today = businessToday();
  const [{ jobs }, staff] = await Promise.all([listJobs(), listAssignableStaff()]);

  const department: Department | null = isDepartment(params.dept) && ACTIVE_DEPARTMENTS.includes(params.dept) ? params.dept : null;
  // No choice made: production staff see their own board, the office sees everyone's.
  const personParam = params.person ?? (user.role === "production" && user.staffId !== null ? user.staffId : "all");
  const person = personParam === "none" ? "none" : staff.some((option) => option.id === personParam) ? personParam : null;
  const filter: JobFilter = { department, person };
  const blocker: Blocker | null = isBlocker(params.blocker) ? params.blocker : null;

  const mine = jobs.filter((job) => matchesFilter(job, filter)).sort(byDue);
  const ready = mine.filter((job) => job.phase === "ready" || job.phase === "running");
  // The blocker filter narrows only the waiting list; its counts follow the department and person chosen.
  const counts = blockerCounts(mine);
  const waiting = mine.filter((job) => matchesBlocker(job, blocker));
  const finished = mine.filter((job) => doneToday(job, today)).length;
  const personName = person === null ? null : person === "none" ? null : (staff.find((option) => option.id === person)?.name ?? null);

  const query = (changes: { dept?: string | null; person?: string | null; blocker?: string | null }) => {
    const next = new URLSearchParams();
    const dept = changes.dept === undefined ? department : changes.dept;
    const who = changes.person === undefined ? (person ?? "all") : changes.person;
    const kind = changes.blocker === undefined ? blocker : changes.blocker;
    if (dept) next.set("dept", dept);
    if (who) next.set("person", who);
    if (kind) next.set("blocker", kind);
    const text = next.toString();
    return text ? `/admin/floor?${text}` : "/admin/floor";
  };
  const back = query({});
  const notice = params.notice ? NOTICES[params.notice] : undefined;

  return (
    <main className="min-h-screen bg-ink px-4 py-5 text-foreground md:px-8 md:py-7">
      <LiveRefresh seconds={30} />
      <div className="mx-auto flex max-w-7xl flex-col gap-6">
        <header className="flex flex-wrap items-center gap-4">
          <Link
            href={user.role === "production" ? "/admin/inbox" : "/admin/today"}
            className="inline-flex size-12 items-center justify-center rounded-full border border-line-strong text-slate hover:text-foreground"
          >
            <ArrowLeft aria-hidden="true" className="size-5" />
            <span className="sr-only">Back office</span>
          </Link>
          <div className="min-w-0 flex-1">
            <p className="text-base text-slate">
              {department === null ? "All departments" : DEPARTMENT_LABELS[department]} · {longToday()}
            </p>
            <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">
              {personName ? `${personName.split(/\s+/)[0]}’s board` : person === "none" ? "Jobs nobody has" : "Production floor"}
            </h1>
          </div>
          <p className="inline-flex min-h-12 items-center rounded-xl border border-line-strong px-4 text-base font-medium">Done today · {finished}</p>
        </header>

        <div className="flex flex-wrap items-center gap-3">
          <nav aria-label="Department" className="flex flex-wrap gap-2">
            <Pick href={query({ dept: null })} current={department === null}>
              All
            </Pick>
            {ACTIVE_DEPARTMENTS.map((option) => (
              <Pick key={option} href={query({ dept: option })} current={department === option}>
                {DEPARTMENT_LABELS[option]}
              </Pick>
            ))}
          </nav>
          <form method="get" action="/admin/floor" className="flex flex-wrap items-center gap-2">
            {department ? <input type="hidden" name="dept" value={department} /> : null}
            {blocker ? <input type="hidden" name="blocker" value={blocker} /> : null}
            <label htmlFor="floor-person" className="sr-only">
              Person
            </label>
            <select id="floor-person" name="person" defaultValue={person ?? "all"} className="h-12 rounded-xl border border-line-strong bg-raised px-4 text-base text-foreground">
              <option value="all">Everyone</option>
              {staff.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
              <option value="none">Nobody assigned</option>
            </select>
            <button type="submit" className="h-12 rounded-xl border border-line-strong px-5 text-base font-medium hover:bg-raised">
              Show
            </button>
          </form>
        </div>

        {notice ? (
          <p role={notice.good ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-base font-medium ${notice.good ? "border-lime/40 text-lime" : "border-danger/60 text-danger"}`}>
            {notice.text}
          </p>
        ) : null}

        <div className="grid items-start gap-6 lg:grid-cols-2">
          <section aria-labelledby="ready-heading" className="flex flex-col gap-4">
            <h2 id="ready-heading" className="flex items-center gap-3 text-2xl font-semibold">
              <span aria-hidden="true" className="size-3 rounded-full bg-lime" />
              Ready to run <span className="text-base font-medium text-slate">{ready.length}</span>
            </h2>
            {ready.length === 0 ? <Empty>Nothing is ready to run yet.</Empty> : ready.map((job) => <ReadyCard key={job.id} job={job} today={today} back={back} />)}
          </section>

          <section aria-labelledby="waiting-heading" className="flex flex-col gap-4">
            <h2 id="waiting-heading" className="flex items-center gap-3 text-2xl font-semibold">
              <span aria-hidden="true" className="size-3 rounded-full bg-notice" />
              Waiting on… <span className="text-base font-medium text-slate">{waiting.length}</span>
            </h2>
            <nav aria-label="Waiting on filter" className="flex flex-wrap gap-2">
              <Pick href={query({ blocker: null })} current={blocker === null} currentKind="true">
                All · {counts.all}
              </Pick>
              {BLOCKERS.map((option) => (
                <Pick key={option} href={query({ blocker: option })} current={blocker === option} currentKind="true">
                  {BLOCKER_LABELS[option]} · {counts[option]}
                </Pick>
              ))}
            </nav>
            {counts.all === 0 ? (
              <Empty>Nothing is waiting.</Empty>
            ) : waiting.length === 0 && blocker !== null ? (
              <Empty>{NOTHING_WAITING_ON[blocker]}</Empty>
            ) : (
              waiting.map((job) => <WaitingCard key={job.id} job={job} today={today} />)
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

function Pick({ href, current, children, currentKind = "page" }: { href: string; current: boolean; children: React.ReactNode; currentKind?: "page" | "true" }) {
  return (
    <Link
      href={href}
      aria-current={current ? currentKind : undefined}
      className={`inline-flex min-h-12 items-center rounded-xl px-5 text-base font-semibold ${current ? "bg-foreground text-ink" : "border border-line-strong text-foreground hover:bg-raised"}`}
    >
      {children}
    </Link>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl border border-dashed border-line px-5 py-10 text-center text-base text-slate">{children}</p>;
}

function CardHead({ job, today }: { job: JobView; today: string }) {
  const late = isOverdue(job, today);
  return (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="min-w-0 text-xl font-semibold break-words">{job.customer}</h3>
        <p className={`text-sm whitespace-nowrap ${late ? "font-bold text-danger" : "text-slate"}`}>
          Due {shortDay(job.due)}
          {late ? " · late" : ""}
        </p>
      </div>
      <p className="text-base text-slate">
        {job.title} · {departmentName(job)} · #{job.ref}
      </p>
    </>
  );
}

function ReadyCard({ job, today, back }: { job: JobView; today: string; back: string }) {
  const running = job.phase === "running";
  const hasDst = job.checks.some((check) => check.key === "digitized" && check.state === "done");
  return (
    <article className={`flex flex-col gap-3 rounded-2xl border-2 bg-charcoal p-5 ${running ? "border-lime" : "border-line"}`}>
      <CardHead job={job} today={today} />
      <ul aria-label="Checks" className="flex flex-wrap gap-2 text-sm font-semibold">
        {job.checks
          .filter((check) => check.state === "done")
          .map((check) => (
            <li key={check.key} className="inline-flex items-center gap-1.5 rounded-full bg-lime/15 px-3 py-1.5 text-lime">
              <Check aria-hidden="true" className="size-4" />
              {check.label}
            </li>
          ))}
      </ul>
      <div className="flex flex-wrap gap-3">
        <form action={running ? finishJobAction : startJobAction} className="min-w-[12rem] flex-1">
          <input type="hidden" name="jobId" value={job.id} />
          <input type="hidden" name="back" value={back} />
          <button type="submit" className="h-14 w-full rounded-xl bg-lime px-6 text-lg font-bold text-ink hover:bg-lime-deep">
            {running ? "Done" : "Start job"}
          </button>
        </form>
        {hasDst ? (
          <a href={`/admin/floor/dst/${job.id}`} className="inline-flex h-14 items-center gap-2 rounded-xl border border-line-strong px-5 text-base font-semibold hover:bg-raised">
            <Download aria-hidden="true" className="size-5" />
            Open DST
          </a>
        ) : null}
      </div>
      {running ? <p className="text-sm font-medium text-lime">Running now</p> : null}
    </article>
  );
}

function WaitingCard({ job, today }: { job: JobView; today: string }) {
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-line bg-charcoal p-5">
      <CardHead job={job} today={today} />
      <ul aria-label="Waiting on" className="flex flex-col gap-2">
        {job.waiting.length === 0 ? (
          <li className="flex items-center gap-3 rounded-xl bg-notice/15 px-4 py-3 text-base font-semibold text-notice">
            <CircleAlert aria-hidden="true" className="size-5 shrink-0" />
            The office hasn&apos;t picked a department yet
          </li>
        ) : (
          job.waiting.map((reason) => {
            const Icon = REASON_ICONS[reason];
            return (
              <li key={reason} className={`flex items-center gap-3 rounded-xl px-4 py-3 text-base font-semibold ${reason === "proof" || reason === "unpaid" ? "bg-danger/15 text-danger" : "bg-notice/15 text-notice"}`}>
                <Icon aria-hidden="true" className="size-5 shrink-0" />
                {WAITING_TEXT[reason]}
              </li>
            );
          })
        )}
      </ul>
    </article>
  );
}
