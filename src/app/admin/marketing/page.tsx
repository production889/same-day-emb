import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { VIDEO_LABELS, VIDEO_STATUSES, byMonth, countByStatus, isMonth, monthLabel, monthOf, nextStatus } from "@/domain/marketing";
import { businessToday } from "@/domain/pricing";
import { requireMarketing } from "@/server/auth";
import { listVideos, type Video } from "@/server/marketing-db";

import { AdminShell } from "../admin-shell";
import { Pill, shortDay } from "../production-ui";
import { moveVideoAction } from "./actions";

export const metadata: Metadata = { title: "Marketing" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = { saved: "Saved.", deleted: "Video deleted." };
const selectClass = "h-11 rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";

/** Every video by stage, for one month at a time. The office and marketing see the same board. */
export default async function MarketingPage({ searchParams }: { searchParams: Promise<{ month?: string; person?: string; notice?: string }> }) {
  await requireMarketing();
  const params = await searchParams;
  const all = await listVideos();
  const thisMonth = businessToday().slice(0, 7);
  const month = params.month === "all" || params.month === "older" || (params.month !== undefined && isMonth(params.month)) ? params.month : thisMonth;
  const people = [...new Set(all.flatMap((video) => video.people))].sort((a, b) => a.localeCompare(b));
  const person = params.person !== undefined && people.includes(params.person) ? params.person : "";

  const forPerson = person === "" ? all : all.filter((video) => video.people.includes(person));
  const months = byMonth(forPerson, [...new Set([thisMonth, ...(isMonth(month) ? [month] : [])])]);
  const shown = month === "all" ? forPerson : forPerson.filter((video) => (monthOf(video) ?? "older") === month);
  const counts = countByStatus(shown);
  const label = month === "all" ? "All months" : monthLabel(month === "older" ? null : month);
  const monthHref = (value: string) => `/admin/marketing?${new URLSearchParams({ month: value, ...(person ? { person } : {}) })}`;

  return (
    <AdminShell active="marketing">
      <div className="mx-auto flex max-w-[96rem] flex-col gap-6 px-5 py-8 md:px-8 lg:py-10">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Marketing</h1>
            <p className="mt-1 text-sm text-slate">
              {label}: {counts.posted} of {shown.length} {shown.length === 1 ? "video" : "videos"} posted
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/marketing/import" className={buttonVariants({ size: "md", variant: "outline" })}>
              Import from the sheet
            </Link>
            <Link href={`/admin/marketing/new${isMonth(month) ? `?month=${month}` : ""}`} className={buttonVariants({ size: "md" })}>
              New video
            </Link>
          </div>
        </header>
        {params.notice && NOTICES[params.notice] ? (
          <p role="status" className="text-sm font-semibold text-lime">
            {NOTICES[params.notice]}
          </p>
        ) : null}

        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5 text-sm text-slate">
            Month
            <select key={month} name="month" defaultValue={month} className={selectClass}>
              <option value="all">All months</option>
              {months.map((row) => (
                <option key={row.month ?? "older"} value={row.month ?? "older"}>
                  {monthLabel(row.month)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-sm text-slate">
            Who is in it
            <select key={person} name="person" defaultValue={person} className={selectClass}>
              <option value="">Anyone</option>
              {people.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="md" variant="secondary" className="h-11">
            Show
          </Button>
        </form>

        {/* Where the columns stack, the later stages are far down the page. */}
        <nav aria-label="Stages" className="grid grid-cols-2 gap-2 sm:grid-cols-5 2xl:hidden">
          {VIDEO_STATUSES.map((status) => (
            <a key={status} href={`#${status}`} className="flex items-baseline justify-between gap-2 rounded-lg border border-line bg-charcoal px-3.5 py-2.5 text-sm text-slate hover:border-line-strong">
              {VIDEO_LABELS[status]} <span className="text-lg font-semibold text-foreground tabular-nums">{counts[status]}</span>
            </a>
          ))}
        </nav>

        <div className="grid items-start gap-5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
          {VIDEO_STATUSES.map((status) => (
            <section key={status} id={status} aria-label={VIDEO_LABELS[status]} className="flex scroll-mt-20 min-w-0 flex-col gap-3">
              <h2 className="flex items-baseline gap-2 font-semibold">
                {VIDEO_LABELS[status]} <span className="text-sm font-medium text-slate tabular-nums">{counts[status]}</span>
              </h2>
              {counts[status] === 0 ? (
                <p className="rounded-xl border border-dashed border-line px-4 py-8 text-center text-sm text-slate">Nothing here.</p>
              ) : (
                shown.filter((video) => video.status === status).map((video) => <VideoCard key={video.id} video={video} showMonth={month === "all"} />)
              )}
            </section>
          ))}
        </div>

        <section aria-labelledby="by-month" className="mt-4">
          <h2 id="by-month" className="font-semibold">
            By month{person ? ` · ${person}` : ""}
          </h2>
          <div className="mt-3 overflow-x-auto rounded-xl border border-line bg-charcoal">
            <table className="w-full min-w-[40rem] text-sm">
              <thead>
                <tr className="border-b border-line text-slate">
                  <th scope="col" className="px-4 py-3 text-left font-medium">
                    Month
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-medium">
                    Total
                  </th>
                  {VIDEO_STATUSES.map((status) => (
                    <th key={status} scope="col" className="px-4 py-3 text-right font-medium">
                      {VIDEO_LABELS[status]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {months.map((row) => (
                  <tr key={row.month ?? "older"} className={(row.month ?? "older") === month ? "bg-raised/60" : ""}>
                    <th scope="row" className="px-4 py-3 text-left font-medium">
                      <Link href={monthHref(row.month ?? "older")} className="hover:underline">
                        {monthLabel(row.month)}
                      </Link>
                    </th>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">{row.total}</td>
                    {VIDEO_STATUSES.map((status) => (
                      <td key={status} className={`px-4 py-3 text-right tabular-nums ${row.counts[status] === 0 ? "text-slate" : ""}`}>
                        {row.counts[status]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AdminShell>
  );
}

function VideoCard({ video, showMonth }: { video: Video; showMonth: boolean }) {
  const next = nextStatus(video.status);
  return (
    <article className="flex flex-col gap-2 rounded-xl border border-line bg-charcoal p-4">
      <h3 className="font-semibold break-words">
        <Link href={`/admin/marketing/${video.id}`} className="hover:underline">
          {video.title}
        </Link>
      </h3>
      {video.people.length > 0 ? <p className="text-sm text-slate">With {video.people.join(", ")}</p> : null}
      {video.styles.length > 0 ? (
        <p className="flex flex-wrap gap-1.5">
          {video.styles.map((style) => (
            <Pill key={style} tone="info">
              {style}
            </Pill>
          ))}
        </p>
      ) : null}
      {video.platforms.length > 0 ? <p className="text-sm text-slate">{video.platforms.join(" · ")}</p> : null}
      {showMonth || video.status === "posted" ? (
        <p className="text-sm text-slate">{[showMonth ? monthLabel(monthOf(video)) : null, video.status === "posted" ? (video.postedOn ? `Posted ${shortDay(video.postedOn)}` : "No date posted") : null].filter(Boolean).join(" · ")}</p>
      ) : null}
      {video.link || next ? (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
          {next ? (
            <form action={moveVideoAction}>
              <input type="hidden" name="id" value={video.id} />
              <input type="hidden" name="status" value={next} />
              <Button type="submit" variant="outline" className="h-9" aria-label={`Move ${video.title} to ${VIDEO_LABELS[next]}`}>
                → {VIDEO_LABELS[next]}
              </Button>
            </form>
          ) : null}
          {video.link ? (
            <a href={video.link} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-medium text-slate hover:text-foreground">
              Video link <ExternalLink aria-hidden="true" className="size-3.5" />
              <span className="sr-only">for {video.title}, opens in a new tab</span>
            </a>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
