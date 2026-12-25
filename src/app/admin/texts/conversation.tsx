import { hideAmounts, isMoneyMessage } from "@/domain/production-view";
import type { SmsRow } from "@/server/sms-db";
import type { NoteRow } from "@/server/team-notes";

import { timestamp } from "../format";

const KIND_LABELS: Record<string, string> = {
  "follow-up": "Follow-up",
  "quote-link": "Quote link",
  "payment-link": "Payment link",
  "invoice-link": "Invoice link",
  "payment-reminder": "Payment reminder",
  "ai-reply": "AI assistant",
  "ai-mockup": "AI mockup",
  assistant: "Jr",
  reply: "Reply",
  "new-text": "New text",
};

const pictureClass = "max-h-64 w-auto max-w-full rounded-xl bg-white";

function Message({ message, showMoney }: { message: SmsRow; showMoney: boolean }) {
  if (!showMoney && isMoneyMessage(message)) {
    return <li className="self-center text-sm text-slate">A quote or payment message, handled by the front office · {timestamp(message.created_at)}</li>;
  }
  return (
    <li className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${message.direction === "out" ? "self-end bg-lime/15" : "self-start bg-raised"}`}>
      <p className="whitespace-pre-wrap break-words">{showMoney ? message.body : hideAmounts(message.body)}</p>
      {message.sent_media.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {message.sent_media.map((path) => (
            <a key={path} href={path} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={path} alt="Picture sent to the customer" className={pictureClass} />
            </a>
          ))}
        </div>
      ) : message.media_ids.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {message.media_ids.map((mediaId) => (
            <a key={mediaId} href={`/admin/texts/pictures/${mediaId}`} target="_blank" rel="noreferrer">
              {/* Served by this site to signed-in staff; next/image sets an inline style the CSP blocks. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/admin/texts/pictures/${mediaId}`} alt="Picture the customer texted" className={pictureClass} />
            </a>
          ))}
        </div>
      ) : message.media_count > 0 ? (
        <p className="mt-1 text-sm text-slate">
          {message.media_count} attachment(s) {message.media_saved_at ? `that aren't pictures. ${showMoney ? "Open them in the Twilio console." : "Ask the front office for them."}` : "couldn't be loaded from Twilio yet. Reload in a minute."}
        </p>
      ) : null}
      <p className="mt-1 text-sm text-slate">
        {timestamp(message.created_at)}
        {message.direction === "out" ? ` · ${KIND_LABELS[message.kind] ?? "Text"}${message.sent_by ? ` · ${message.sent_by}` : ""}${message.status === "failed" ? " · not delivered" : ""}` : ""}
      </p>
    </li>
  );
}

/** A customer's texts with the team's internal notes between them, oldest first. Without showMoney, nothing about prices is sent to the browser. */
export function Conversation({ messages, notes, showMoney }: { messages: SmsRow[]; notes: NoteRow[]; showMoney: boolean }) {
  const entries = [
    ...messages.map((message) => ({ at: new Date(message.created_at).getTime(), message, note: null })),
    ...notes.map((note) => ({ at: new Date(note.created_at).getTime(), message: null, note })),
  ].sort((a, b) => a.at - b.at);
  return (
    <ol className="mt-4 flex flex-col gap-3">
      {entries.map(({ message, note }) =>
        message ? (
          <Message key={`text-${message.id}`} message={message} showMoney={showMoney} />
        ) : (
          <li key={`note-${note.id}`} className="rounded-2xl border border-dashed border-notice px-4 py-3 text-sm">
            <p className="text-sm font-semibold text-notice">Internal note · the customer can&apos;t see this</p>
            <p className="mt-1 whitespace-pre-wrap break-words">{showMoney ? note.body : hideAmounts(note.body)}</p>
            <p className="mt-1 text-sm text-slate">
              {timestamp(note.created_at)} · {note.author_name}
            </p>
          </li>
        ),
      )}
    </ol>
  );
}
