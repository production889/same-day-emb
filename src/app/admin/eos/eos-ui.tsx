import Link from "next/link";

import type { Person } from "@/server/eos-db";

import { AdminShell } from "../admin-shell";

/** Pieces every EOS page shares. */

export const cardClass = "rounded-xl border border-line bg-charcoal";
export const fieldClass = "h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
export const areaClass = "min-h-24 w-full rounded-lg border border-line-strong bg-raised/60 px-3.5 py-2.5 text-base text-foreground";
export const labelClass = "flex flex-col gap-1.5 text-sm font-semibold";
export const smallButton = "inline-flex h-9 items-center rounded-lg border border-line-strong px-3 text-sm font-medium hover:bg-raised";
export const primaryButton = "inline-flex h-11 items-center rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-lime-deep";

export const EOS_TABS = [
  { key: "guide", href: "/admin/eos/guide", label: "Start here" },
  { key: "home", href: "/admin/eos", label: "Overview" },
  { key: "scorecard", href: "/admin/eos/scorecard", label: "Scorecard" },
  { key: "rocks", href: "/admin/eos/rocks", label: "Rocks" },
  { key: "issues", href: "/admin/eos/issues", label: "Issues" },
  { key: "todos", href: "/admin/eos/todos", label: "To-dos" },
  { key: "l10", href: "/admin/eos/l10", label: "Level 10" },
  { key: "vto", href: "/admin/eos/vto", label: "V/TO" },
  { key: "chart", href: "/admin/eos/accountability", label: "Accountability" },
] as const;

export type EosTab = (typeof EOS_TABS)[number]["key"];

export function EosFrame({ tab, title, intro, actions, children }: { tab: EosTab; title: string; intro?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <AdminShell active="eos">
      <div className="mx-auto flex max-w-[80rem] flex-col gap-6 px-5 py-8 md:px-8 lg:py-10">
        <nav aria-label="EOS tools" className="-mx-1 flex gap-1 overflow-x-auto pb-1">
          {EOS_TABS.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              aria-current={item.key === tab ? "page" : undefined}
              className={`shrink-0 rounded-lg px-3 py-2 text-sm font-medium ${item.key === tab ? "bg-raised text-foreground" : "text-slate hover:bg-raised/60 hover:text-foreground"}`}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{title}</h1>
            {intro ? <p className="mt-1 max-w-3xl text-sm text-slate">{intro}</p> : null}
          </div>
          {actions}
        </header>
        {children}
      </div>
    </AdminShell>
  );
}

export function PersonSelect({ people, value, name = "who", label = "Who" }: { people: Person[]; value?: string; name?: string; label?: string }) {
  return (
    <label className={labelClass}>
      {label}
      <select name={name} defaultValue={value ?? people[0]?.key} required className={fieldClass}>
        {people.map((person) => (
          <option key={person.key} value={person.key}>
            {person.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A person's name from their key. Someone whose login was turned off still shows as "Former integrator". */
export const nameOf = (people: Person[], key: string): string => people.find((person) => person.key === key)?.name ?? "Former integrator";

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="px-5 py-8 text-center text-sm text-slate">{children}</p>;
}
