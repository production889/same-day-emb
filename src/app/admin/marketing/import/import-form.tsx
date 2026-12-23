"use client";

import Link from "next/link";
import { useActionState } from "react";

import { Button } from "@/components/ui/button";

import { importPlannerAction } from "../actions";

export function ImportForm() {
  const [state, action, working] = useActionState(importPlannerAction, { error: null, result: null });
  return (
    <form action={action} className="mt-6 flex flex-col items-start gap-4">
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Planner tab (.csv)
        <input type="file" name="file" accept=".csv,text/csv" required className="rounded-lg border border-line-strong bg-raised/60 p-2.5 text-sm font-normal text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-raised file:px-3 file:py-1.5 file:font-medium file:text-foreground" />
      </label>
      <Button type="submit" size="md" disabled={working}>
        {working ? "Importing…" : "Import"}
      </Button>
      {state.error && !working ? (
        <p role="alert" className="text-sm font-semibold text-danger">
          {state.error}
        </p>
      ) : null}
      {state.result && !working ? (
        <div role="status" className="w-full rounded-xl border border-line bg-charcoal p-4 text-sm">
          <p className="font-semibold">
            {state.result.added} added{state.result.skipped > 0 ? `, ${state.result.skipped} already here or listed twice` : ""}.
          </p>
          {state.result.warnings.length > 0 ? (
            <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-slate">
              {state.result.warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          ) : null}
          <Link href="/admin/marketing?month=all" className="mt-3 inline-block font-medium text-lime hover:underline">
            See all videos
          </Link>
        </div>
      ) : null}
    </form>
  );
}
