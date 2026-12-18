"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

import { replyTextAction } from "./actions";
import { PicturePicker } from "./picture-picker";

function SendButton({ preparing }: { preparing: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="md" className="self-start" disabled={pending || preparing}>
      {pending ? "Sending…" : "Send"}
    </Button>
  );
}

/** Answers the open conversation, with words, pictures or both. */
export function ReplyForm({ phone }: { phone: string }) {
  const [pictures, setPictures] = useState({ count: 0, preparing: false });
  return (
    <form action={replyTextAction} className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="phone" value={phone} />
      <label htmlFor="reply" className="text-sm font-semibold">
        Reply
      </label>
      <textarea id="reply" name="body" maxLength={600} rows={3} className="w-full rounded-xl border border-line-strong bg-raised/60 p-3 text-sm text-foreground" />
      <PicturePicker onChange={setPictures} />
      <SendButton preparing={pictures.preparing} />
    </form>
  );
}
