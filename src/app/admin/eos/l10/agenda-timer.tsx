"use client";

import { useEffect, useState } from "react";

import { L10_AGENDA, L10_MINUTES } from "@/domain/eos";

/** The time, read only from click handlers and the ticking interval, never while rendering. */
const timeNow = () => Date.now();

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Walks the meeting through the agenda, showing how long each part has run against its minutes. Kept only in this page. */
export function AgendaTimer() {
  const [part, setPart] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<{ meeting: number; part: number } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null) return;
    const timer = window.setInterval(() => setNow(timeNow()), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  const go = (index: number | null) => {
    const time = timeNow();
    setNow(time);
    setPart(index);
    setStartedAt(index === null ? null : (current) => ({ meeting: current?.meeting ?? time, part: time }));
  };

  const inPart = startedAt ? Math.max(0, Math.floor((now - startedAt.part) / 1000)) : 0;
  const inMeeting = startedAt ? Math.max(0, Math.floor((now - startedAt.meeting) / 1000)) : 0;
  const current = part === null ? null : L10_AGENDA[part];
  const next = part === null ? undefined : L10_AGENDA[part + 1];

  return (
    <div className="flex flex-col gap-4">
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {L10_AGENDA.map((item, index) => (
          <li key={item.key}>
            <a
              href={`#${item.key}`}
              onClick={() => go(index)}
              aria-current={index === part ? "step" : undefined}
              className={`flex h-full flex-col rounded-lg border px-3 py-2 text-sm ${index === part ? "border-lime bg-lime/10" : "border-line hover:border-line-strong"}`}
            >
              <span className="font-semibold">
                {index + 1}. {item.label}
              </span>
              <span className="text-slate">{item.minutes} min</span>
            </a>
          </li>
        ))}
      </ol>
      <div role="timer" aria-live="off" className="flex flex-wrap items-center gap-4 text-sm">
        {current ? (
          <>
            <span className={`text-2xl font-semibold tabular-nums ${inPart > current.minutes * 60 ? "text-danger" : ""}`}>
              {clock(inPart)} <span className="text-base font-normal text-slate">of {current.minutes}:00</span>
            </span>
            <span className="text-slate">Meeting {clock(inMeeting)} of {L10_MINUTES}:00</span>
            {part !== null && next ? (
              <a href={`#${next.key}`} onClick={() => go(part + 1)} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground hover:bg-lime-deep">
                Next: {next.label}
              </a>
            ) : null}
            <button type="button" onClick={() => go(null)} className="inline-flex h-10 items-center rounded-lg border border-line-strong px-3 hover:bg-raised">
              Stop the clock
            </button>
          </>
        ) : (
          <button type="button" onClick={() => go(0)} className="inline-flex h-10 items-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground hover:bg-lime-deep">
            Start the meeting clock
          </button>
        )}
      </div>
    </div>
  );
}
