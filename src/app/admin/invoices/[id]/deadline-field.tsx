"use client";

import { useState } from "react";

import { fieldId } from "../draft-form";
import { useRefreshOn } from "./draft-editor";

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const fieldClass = "h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground [color-scheme:dark]";

/**
 * "Needed by" with a calendar. Clicking the field opens the calendar. When the customer's own words were
 * saved (from an email, say), they are shown above until a date is picked, and kept if none is.
 */
export function DeadlineField({ saved }: { saved: string | null }) {
  const words = saved !== null && !ISO_DAY.test(saved) ? saved : null;
  const [day, setDay] = useState(saved !== null && ISO_DAY.test(saved) ? saved : "");
  const value = day !== "" ? day : (words ?? "");
  useRefreshOn(value);

  return (
    <div className="flex flex-col gap-1.5 text-sm text-slate">
      <label htmlFor={fieldId("deadline")}>Needed by</label>
      {words && day === "" ? <p className="text-foreground">Customer said: &ldquo;{words}&rdquo;. Pick the date you confirmed.</p> : null}
      <div className="flex gap-2">
        <input
          id={fieldId("deadline")}
          type="date"
          value={day}
          onChange={(event) => setDay(event.target.value)}
          onClick={(event) => {
            try {
              event.currentTarget.showPicker();
            } catch {
              // Older browsers open the calendar from their own button instead.
            }
          }}
          className={fieldClass}
        />
        {day !== "" ? (
          <button type="button" onClick={() => setDay("")} className="shrink-0 rounded-lg border border-line-strong px-3 text-sm font-semibold text-foreground hover:border-lime">
            Clear
          </button>
        ) : null}
      </div>
      <input type="hidden" name="deadline" value={value} />
    </div>
  );
}
