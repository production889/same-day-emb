import Link from "next/link";
import { Search } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { ScrollTabs } from "./scroll-tabs";

/** The parts every back office page is built from, so headings, cards, lists and empty states look the same. */

export const pageClass = "mx-auto max-w-6xl px-5 py-8 md:px-8 lg:py-10";
export const cardClass = "rounded-xl border border-line bg-charcoal p-5 md:p-6";
export const listClass = "divide-y divide-line overflow-hidden rounded-xl border border-line bg-charcoal";
export const badgeClass = "inline-flex min-h-7 items-center rounded-full px-3 py-0.5 text-sm font-semibold";
export const selectClass = "h-10 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-sm text-foreground";

/** A page's name, one line about it, and on the right its one main button. */
export function PageHeader({ title, back, badges, action, children }: { title: string; back?: { href: string; label: string }; badges?: React.ReactNode; action?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <header>
      {back ? (
        <Link href={back.href} className="mb-3 inline-block text-sm font-medium text-slate hover:text-foreground">
          ← {back.label}
        </Link>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
            {badges}
          </div>
          {children ? <div className="mt-1 max-w-2xl text-sm text-slate">{children}</div> : null}
        </div>
        {action}
      </div>
    </header>
  );
}

/** What a page says when a list is empty: what will be here, and what to do about it. */
export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children ? <p className="mx-auto mt-1 max-w-md text-sm text-slate">{children}</p> : null}
      {action ? <div className="mt-4 flex flex-wrap justify-center gap-3">{action}</div> : null}
    </div>
  );
}

export interface ListTab {
  key: string;
  href: string;
  label: string;
  count: number;
}

/** The views of one list, with counts. */
export function ListTabs({ label, tabs, active }: { label: string; tabs: ListTab[]; active: string }) {
  return (
    <ScrollTabs label={label}>
      <ul className="flex min-w-max gap-1">
        {tabs.map((tab) => {
          const current = tab.key === active;
          return (
            <li key={tab.key}>
              <Link
                href={tab.href}
                aria-current={current ? "page" : undefined}
                className={`-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors ${
                  current ? "border-foreground text-foreground" : "border-transparent text-slate hover:border-line-strong hover:text-foreground"
                }`}
              >
                <span>{tab.label}</span>
                <span className={`rounded-full px-1.5 py-0.5 text-sm font-semibold tabular-nums ${current ? "bg-raised text-foreground" : "bg-raised/60 text-slate"}`}>{tab.count}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </ScrollTabs>
  );
}

export interface ListFilter {
  name: string;
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
}

/** Search, filters and sorting for a list. A plain form, so the result has its own address and works without JavaScript. */
export function ListSearch({
  action,
  label,
  placeholder,
  q,
  filters,
  hidden = {},
  clearHref,
}: {
  action: string;
  label: string;
  placeholder: string;
  q: string;
  filters: ListFilter[];
  /** Kept as they are, such as the open tab. */
  hidden?: Record<string, string>;
  /** Shown as Clear when something is filtered. */
  clearHref: string | null;
}) {
  return (
    <form key={`${q}|${filters.map((filter) => filter.value).join("|")}`} method="get" action={action} role="search" aria-label={label} className="mt-5 grid grid-cols-2 gap-3 sm:flex sm:flex-row sm:flex-wrap sm:items-end">
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <label className="col-span-2 flex min-w-0 flex-1 flex-col gap-1.5 text-sm text-slate sm:min-w-[16rem]">
        Search
        <span className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate" />
          <Input type="search" name="q" defaultValue={q} maxLength={80} placeholder={placeholder} autoComplete="off" className="h-10 rounded-lg border-line-strong bg-raised/60 pl-9 text-sm text-foreground" />
        </span>
      </label>
      {filters.map((filter) => (
        <label key={filter.name} className="flex min-w-0 flex-col gap-1.5 text-sm text-slate">
          {filter.label}
          <select name={filter.name} defaultValue={filter.value} className={selectClass}>
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      <div className="col-span-2 flex gap-2">
        <button type="submit" className={buttonVariants({ variant: "secondary", size: "md" })}>
          Apply
        </button>
        {clearHref ? (
          <Link href={clearHref} className={buttonVariants({ variant: "ghost", size: "md" })}>
            Clear
          </Link>
        ) : null}
      </div>
    </form>
  );
}

/** An address with these values in it, leaving out empty ones. */
export function listHref(path: string, params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])));
  return query.size > 0 ? `${path}?${query}` : path;
}
