"use client";

import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";

/** How many conversations an open day shows before "Show more". */
const FIRST = 10;

export interface DayRow {
  phone: string;
  unread: number;
  content: React.ReactNode;
}

const NewCount = ({ count }: { count: number }) => (count > 0 ? <span className="inline-flex h-6 items-center rounded-full bg-lime px-2.5 text-sm font-semibold text-ink">{count} new</span> : null);
const unreadIn = (rows: DayRow[]) => rows.reduce((sum, row) => sum + row.unread, 0);

/** One day's conversations under a heading that opens and closes them. What staff open stays open while they move between chats. */
export function DaySection({ label, rows, startOpen, selected }: { label: string; rows: DayRow[]; startOpen: boolean; selected: string | null }) {
  const listId = useId();
  const chosen = rows.findIndex((row) => row.phone === selected);
  const [open, setOpen] = useState(startOpen || chosen >= 0);
  const [all, setAll] = useState(chosen >= FIRST);
  const rest = rows.slice(FIRST);

  return (
    <section>
      <h3>
        <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center gap-2 rounded-lg px-3 text-left hover:bg-raised">
          <ChevronRight aria-hidden="true" className={`size-4 shrink-0 text-slate ${open ? "rotate-90" : ""}`} />
          <span className="font-semibold">{label}</span>
          <span className="flex-1 text-sm text-slate">
            {rows.length}
            <span className="sr-only"> {rows.length === 1 ? "conversation" : "conversations"}</span>
          </span>
          <NewCount count={unreadIn(rows)} />
        </button>
      </h3>
      <div id={listId} hidden={!open}>
        <ul className="flex flex-col divide-y divide-line">
          {rows.map((row, index) => (
            <li key={row.phone} hidden={!all && index >= FIRST}>
              {row.content}
            </li>
          ))}
        </ul>
        {rest.length > 0 ? (
          <button type="button" onClick={() => setAll(!all)} className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 text-left text-sm font-semibold text-lime hover:bg-raised">
            {all ? "Show fewer" : `Show ${rest.length} more`}
            {all ? null : <NewCount count={unreadIn(rest)} />}
          </button>
        ) : null}
      </div>
    </section>
  );
}
