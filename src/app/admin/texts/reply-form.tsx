"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";
import { findMentions, type Taggable } from "@/domain/mentions";
import { takeInvoiceCommand } from "@/domain/text-invoice";

import { replyTextAction } from "./actions";
import { PicturePicker } from "./picture-picker";

function SendButton({ preparing, invoice }: { preparing: boolean; invoice: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="md" className="self-start" disabled={pending || preparing}>
      {invoice ? (pending ? "Making the draft invoice…" : "Send and draft invoice") : pending ? "Sending…" : "Send"}
    </Button>
  );
}

/** Answers the open conversation, with words, pictures or both. For the office, "@invoice" also makes a draft invoice from it. */
export function ReplyForm({ phone, people, canInvoice = false }: { phone: string; people: Taggable[]; canInvoice?: boolean }) {
  const [pictures, setPictures] = useState({ count: 0, preparing: false });
  // A colleague's tag typed here would go to the customer.
  const [tagged, setTagged] = useState(false);
  const [invoice, setInvoice] = useState(false);
  return (
    <form action={replyTextAction} className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="phone" value={phone} />
      <label htmlFor="reply" className="text-sm font-semibold">
        Reply to the customer
      </label>
      <textarea id="reply" name="body" maxLength={600} rows={3} onChange={(event) => {
          setTagged(findMentions(event.target.value, people).keys.length > 0);
          setInvoice(canInvoice && takeInvoiceCommand(event.target.value).invoice);
        }} className="w-full rounded-xl border border-line-strong bg-raised/60 p-3 text-sm text-foreground" />
      {tagged ? (
        <p role="alert" className="text-sm font-semibold text-notice">
          This goes to the customer. To ask someone on the team, use the internal note below.
        </p>
      ) : null}
      {canInvoice ? (
        <p aria-live="polite" className={`text-xs ${invoice ? "font-semibold text-lime" : "text-slate"}`}>
          {invoice ? "The customer won't see @invoice. A draft invoice opens next, for you to check." : "Type @invoice to make a draft invoice from this conversation."}
        </p>
      ) : null}
      <PicturePicker onChange={setPictures} />
      <SendButton preparing={pictures.preparing} invoice={invoice} />
    </form>
  );
}
