"use client";

import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { MAX_MESSAGE } from "@/domain/team-messages";

import { sendMessageAction } from "./actions";

function SendButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="md" className="self-start" disabled={pending}>
      {pending ? "Sending…" : "Send"}
    </Button>
  );
}

/** Writes in the open conversation. Enter sends; Shift+Enter starts a new line. The box empties once it's sent. */
export function MessageForm({ thread, to }: { thread: string; to: string }) {
  return (
    <form action={sendMessageAction} className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="thread" value={thread} />
      <label htmlFor="message" className="text-sm font-semibold">
        Message {to}
      </label>
      <textarea
        id="message"
        name="body"
        rows={2}
        maxLength={MAX_MESSAGE}
        required
        autoFocus
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            if (event.currentTarget.value.trim() !== "") event.currentTarget.form?.requestSubmit();
          }
        }}
        className="w-full rounded-xl border border-line-strong bg-raised/60 p-3 text-sm text-foreground"
      />
      <p className="text-xs text-slate">Enter sends. Shift+Enter starts a new line. Only the team sees this.</p>
      <SendButton />
    </form>
  );
}
