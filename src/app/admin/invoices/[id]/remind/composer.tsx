"use client";

import { useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_REMINDER_LENGTH } from "@/domain/payment-reminder";

import { textReminderAction } from "../../actions";

const fieldClass = "rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";

/**
 * The reminder wording, ready to edit. It can be sent from the business number (when texting is set up),
 * or opened in the phone's own Messages app, or copied.
 */
export function ReminderComposer({ invoiceId, draft, phone: savedPhone, textingOn }: { invoiceId: string; draft: string; phone: string; textingOn: boolean }) {
  const [body, setBody] = useState(draft);
  const [phone, setPhone] = useState(savedPhone);
  const [copied, setCopied] = useState(false);
  const digits = phone.replace(/[^\d+]/g, "");
  const tooLong = body.length > MAX_REMINDER_LENGTH;

  async function copy() {
    try {
      await navigator.clipboard.writeText(body);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <form action={textReminderAction} className="mt-5 flex flex-col gap-4">
      <input type="hidden" name="id" value={invoiceId} />
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Customer&apos;s mobile
        <Input name="phone" type="tel" maxLength={30} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="(909) 555-0123" autoComplete="off" className={`h-11 ${fieldClass}`} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Message
        <textarea
          name="body"
          rows={6}
          value={body}
          onChange={(event) => {
            setBody(event.target.value);
            setCopied(false);
          }}
          className={`border py-3 ${fieldClass}`}
        />
        <span className={`text-xs font-normal ${tooLong ? "text-danger" : "text-slate"}`}>
          {body.length} of {MAX_REMINDER_LENGTH} characters
        </span>
      </label>
      <div className="flex flex-wrap gap-3">
        {textingOn ? (
          <Button type="submit" size="md" disabled={tooLong || body.trim() === ""}>
            Send text
          </Button>
        ) : null}
        <a href={`sms:${digits}?&body=${encodeURIComponent(body)}`} className={buttonVariants({ size: "md", variant: textingOn ? "outline" : "default" })}>
          Open in Messages
        </a>
        <Button type="button" size="md" variant="outline" onClick={copy}>
          {copied ? "Copied" : "Copy text"}
        </Button>
      </div>
      <p className="text-sm text-slate">
        {textingOn
          ? "Send text sends it from the business number and saves it under Texts. A new number here is saved to the customer."
          : "Texting from the business number isn't set up yet. Open in Messages starts the text on this phone or Mac, ready to send."}
      </p>
    </form>
  );
}
