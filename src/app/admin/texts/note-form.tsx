"use client";

import { useActionState, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { Taggable } from "@/domain/mentions";

import { addNoteAction } from "./actions";

/** Writes an internal note. Kept apart from the reply box, in its own color, because it never goes to the customer. */
export function NoteForm({ phone, people }: { phone: string; people: Taggable[] }) {
  const [state, action, saving] = useActionState(addNoteAction, { error: null });
  const [note, setNote] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  function tag(person: Taggable) {
    setNote((current) => `${current}${current === "" || /\s$/.test(current) ? "" : " "}@${person.username} `);
    box.current?.focus();
  }

  return (
    <form action={action} className="mt-6 flex flex-col gap-3 rounded-2xl border border-dashed border-notice p-4">
      <input type="hidden" name="phone" value={phone} />
      <label htmlFor="note" className="text-sm font-semibold text-notice">
        Internal note. The customer won&apos;t see it.
      </label>
      {people.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-slate">Tag:</span>
          {people.map((person) => (
            <button key={person.key} type="button" onClick={() => tag(person)} className="inline-flex h-9 items-center rounded-full border border-line-strong px-3 font-semibold hover:border-notice">
              @{person.name}
            </button>
          ))}
        </div>
      ) : null}
      <textarea
        ref={box}
        id="note"
        name="note"
        rows={2}
        maxLength={1000}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder={people[0] ? `@${people[0].username} can we use the image they sent?` : undefined}
        className="w-full rounded-xl border border-line-strong bg-raised/60 p-3 text-sm text-foreground"
      />
      {state.error && !saving ? (
        <p role="alert" className="text-sm font-semibold text-notice">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="md" variant="outline" className="self-start" disabled={saving}>
        {saving ? "Saving…" : "Save note"}
      </Button>
    </form>
  );
}
