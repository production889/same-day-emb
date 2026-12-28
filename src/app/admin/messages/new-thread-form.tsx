"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import type { Taggable } from "@/domain/mentions";
import { MAX_GROUP_NAME, MAX_MESSAGE } from "@/domain/team-messages";

import { startThreadAction } from "./actions";

/** Picks one person for a one-on-one, or several for a group, and writes the first message. */
export function NewThreadForm({ people }: { people: Taggable[] }) {
  const [state, action, saving] = useActionState(startThreadAction, { error: null });
  const [picked, setPicked] = useState<string[]>([]);

  if (people.length === 0) {
    return <p className="mt-4 text-sm text-slate">There&apos;s nobody else to message yet. The owner adds people on the Staff tab.</p>;
  }

  return (
    <form action={action} className="mt-4 flex flex-col gap-4">
      <fieldset>
        <legend className="text-sm font-semibold">To</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {people.map((person) => (
            <label key={person.key} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-full border border-line-strong px-3.5 text-sm font-semibold has-[:checked]:border-lime has-[:checked]:bg-lime/15">
              <input
                type="checkbox"
                name="person"
                value={person.key}
                checked={picked.includes(person.key)}
                onChange={(event) => setPicked((current) => (event.target.checked ? [...current, person.key] : current.filter((key) => key !== person.key)))}
                className="size-4 accent-lime"
              />
              {person.name}
            </label>
          ))}
        </div>
      </fieldset>
      {picked.length > 1 ? (
        <div className="flex flex-col gap-2">
          <label htmlFor="group-name" className="text-sm font-semibold">
            Group name <span className="font-normal text-slate">(optional)</span>
          </label>
          <input id="group-name" name="name" maxLength={MAX_GROUP_NAME} placeholder="Saturday rush" className="h-10 rounded-xl border border-line-strong bg-raised/60 px-3 text-sm text-foreground" />
        </div>
      ) : null}
      <div className="flex flex-col gap-2">
        <label htmlFor="first-message" className="text-sm font-semibold">
          Message
        </label>
        <textarea id="first-message" name="body" rows={3} maxLength={MAX_MESSAGE} className="w-full rounded-xl border border-line-strong bg-raised/60 p-3 text-sm text-foreground" />
      </div>
      {state.error && !saving ? (
        <p role="alert" className="text-sm font-semibold text-notice">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="md" className="self-start" disabled={saving}>
        {saving ? "Sending…" : picked.length > 1 ? "Start group" : "Send"}
      </Button>
    </form>
  );
}
