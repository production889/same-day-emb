"use client";

import Link from "next/link";
import { useActionState, useState } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dialable } from "@/domain/follow-up";
import { matchContacts, type TextContact } from "@/domain/text-contacts";

import { newTextAction } from "./actions";
import { PicturePicker } from "./picture-picker";

const MAX_LENGTH = 600;
const fieldClass = "rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";

/**
 * Starts a text to a customer: find them by name or type any mobile number, write the message, send.
 * If it can't be sent, the number and message stay on the page to fix.
 */
export function NewTextForm({ contacts }: { contacts: TextContact[] }) {
  const [state, action, sending] = useActionState(newTextAction, { error: null, to: "", body: "" });
  const [to, setTo] = useState(state.to);
  const [body, setBody] = useState(state.body);
  const [pictures, setPictures] = useState({ count: 0, preparing: false });
  const phone = /\p{L}/u.test(to) ? null : dialable(to);
  const chosen = phone === null ? undefined : contacts.find((contact) => contact.phone === phone);
  const matches = phone === null ? matchContacts(contacts, to) : [];

  return (
    <form action={action} className="mt-4 flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor="new-text-to" className="text-sm font-semibold">
          To
        </label>
        <Input
          id="new-text-to"
          name="to"
          type="text"
          maxLength={80}
          value={to}
          onChange={(event) => setTo(event.target.value)}
          placeholder="Customer name or mobile number"
          autoComplete="off"
          aria-describedby="new-text-to-help"
          className={`h-11 ${fieldClass}`}
        />
        {matches.length > 0 ? (
          <ul aria-label="Matching customers" className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {matches.map((contact) => (
              <li key={contact.phone}>
                <button type="button" onClick={() => setTo(contact.phone)} className="flex w-full flex-wrap items-center justify-between gap-x-3 px-3.5 py-2.5 text-left text-sm hover:bg-raised">
                  <span className="font-semibold">{[contact.name, contact.company].filter(Boolean).join(", ")}</span>
                  <span className="text-slate">
                    {contact.phone}
                    {contact.optedOut ? " · replied STOP" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <p id="new-text-to-help" aria-live="polite" className={`text-sm ${chosen?.optedOut ? "font-semibold text-notice" : "text-slate"}`}>
          {chosen?.optedOut
            ? "This customer replied STOP, so they can't be texted until they reply START."
            : chosen
              ? `Texting ${[chosen.name, chosen.company].filter(Boolean).join(", ")}.`
              : phone
                ? `${phone} isn't on a request or customer record. Only text people who agreed to get texts from the shop.`
                : to.trim() !== "" && matches.length === 0
                  ? "No customer with a mobile number matches. Type the full number, with area code."
                  : "Pick a customer, or type a mobile number with area code."}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="new-text-body" className="text-sm font-semibold">
          Message
        </label>
        <textarea id="new-text-body" name="body" rows={6} maxLength={MAX_LENGTH} value={body} onChange={(event) => setBody(event.target.value)} className={`py-3 ${fieldClass}`} />
        <p className="text-sm text-slate">
          {body.length} of {MAX_LENGTH} characters
        </p>
      </div>
      <PicturePicker onChange={setPictures} />
      {state.error && !sending ? (
        <p role="alert" className="text-sm font-semibold text-notice">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" size="md" disabled={sending || phone === null || pictures.preparing || (body.trim() === "" && pictures.count === 0) || chosen?.optedOut === true}>
          {sending ? "Sending…" : "Send text"}
        </Button>
        <Link href="/admin/texts" className={buttonVariants({ size: "md", variant: "outline" })}>
          Cancel
        </Link>
      </div>
    </form>
  );
}
