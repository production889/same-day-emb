import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Button, buttonVariants } from "@/components/ui/button";
import { dialable } from "@/domain/follow-up";
import { hideAmounts } from "@/domain/production-view";
import { requireStaff, type CurrentUser } from "@/server/auth";
import { countQuotesByStatus } from "@/server/db";
import { contextForPhone, isOptedOut, listMessages } from "@/server/sms-db";
import { listNotes, listTaggable, markTagSeen, mayOpenConversation, personKey, recentlyDone, taggedConversations } from "@/server/team-notes";
import { copyMissingPictures } from "@/server/texting";
import { isTwilioConfigured } from "@/server/twilio";

import { AdminShell } from "../admin-shell";
import { QuoteStatusTabs } from "../quote-status-tabs";
import { timestamp } from "../format";
import { finishTagAction, reopenTagAction } from "../texts/actions";
import { ChatScroll } from "../texts/chat-scroll";
import { Conversation } from "../texts/conversation";
import { LiveRefresh } from "../texts/live-refresh";
import { NoteForm } from "../texts/note-form";
import { ReplyForm } from "../texts/reply-form";
import { NOTE_RESULTS, RESULTS } from "../texts/results";

export const metadata: Metadata = { title: "For you" };
export const dynamic = "force-dynamic";

/** The conversations someone is tagged in. Production staff also answer them here; everyone else does on the Texts tab. */
export default async function InboxPage({ searchParams }: { searchParams: Promise<{ phone?: string; text?: string; note?: string; notice?: string }> }) {
  const user = await requireStaff();
  const { phone: requested, text, note, notice } = await searchParams;
  const phone = requested ? dialable(requested) : null;
  if (phone !== null) {
    if (user.role !== "production") redirect(`/admin/texts?phone=${encodeURIComponent(phone)}`);
    if (!(await mayOpenConversation(user, phone))) redirect("/admin/inbox");
    return <TaggedConversation user={user} phone={phone} text={text} note={note} />;
  }

  const me = personKey(user);
  const [tagged, done] = await Promise.all([taggedConversations(me), recentlyDone(me)]);
  const names = new Map(await Promise.all([...tagged, ...done].map(async (row) => [row.phone, (await contextForPhone(row.phone)).name] as const)));
  const showMoney = user.role !== "production";

  return (
    <AdminShell active={showMoney ? "quotes" : "inbox"}>
    <div className={`mx-auto px-5 py-8 md:px-8 lg:py-10 ${showMoney ? "max-w-6xl" : "max-w-4xl"}`}>
      <LiveRefresh seconds={10} />
      <header>
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">{showMoney ? "Quotes" : "For you"}</h1>
        <p className="mt-1 text-sm text-slate">Conversations you&apos;re tagged in show up here.</p>
      </header>
      {showMoney ? <QuoteStatusTabs active="inbox" counts={await countQuotesByStatus()} /> : null}
      {notice === "done" ? (
        <p role="status" className="mt-5 font-semibold text-lime">
          Marked done.
        </p>
      ) : null}
      {tagged.length === 0 ? (
        <p className="mt-6 rounded-xl border border-line bg-charcoal p-5 md:p-6 text-slate">Nothing for you right now. Keep this page open with the sound on, and you&apos;ll hear when someone tags you.</p>
      ) : (
        <ul className="mt-6 flex flex-col gap-3">
          {tagged.map((row) => (
            <li key={row.phone}>
              <Link href={`/admin/inbox?phone=${encodeURIComponent(row.phone)}`} className={`block rounded-xl border bg-charcoal p-5 hover:border-lime ${row.unread ? "border-lime" : "border-line"}`}>
                <span className="flex items-center justify-between gap-3">
                  <span className="text-lg font-semibold">{names.get(row.phone) ?? row.phone}</span>
                  {row.unread ? <span className="inline-flex h-6 items-center rounded-full bg-lime px-2.5 text-sm font-semibold text-ink">New</span> : null}
                </span>
                <span className="mt-1 block text-sm break-words">
                  <span className="text-slate">{row.from_name}:</span> {showMoney ? row.note : hideAmounts(row.note)}
                </span>
                <span className="mt-1 block text-sm text-slate">{timestamp(row.latest_at.toISOString())}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {done.length > 0 ? (
        <section aria-labelledby="done-heading" className="mt-8">
          <h2 id="done-heading" className="font-semibold">
            Done in the last 7 days
          </h2>
          <ul className="mt-2 flex flex-col divide-y divide-line">
            {done.map((row) => (
              <li key={row.phone} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <span>
                  {names.get(row.phone) ?? row.phone} <span className="text-slate">· {timestamp(row.done_at)}</span>
                </span>
                <form action={reopenTagAction}>
                  <input type="hidden" name="phone" value={row.phone} />
                  <Button type="submit" size="md" variant="outline">
                    Open again
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
    </AdminShell>
  );
}

/** One conversation for production staff: the texts and notes without prices, a reply box, a note box and Done. */
async function TaggedConversation({ user, phone, text, note }: { user: CurrentUser; phone: string; text?: string; note?: string }) {
  const me = personKey(user);
  await markTagSeen(phone, me);
  await copyMissingPictures(phone);
  const [messages, notes, people, context, optedOut] = await Promise.all([listMessages(phone), listNotes(phone), listTaggable(), contextForPhone(phone), isOptedOut(phone)]);
  const others = people.filter((person) => person.key !== me);

  return (
    <AdminShell active="inbox">
    <div className="mx-auto max-w-3xl px-5 py-10 md:px-8">
      <LiveRefresh />
      <Link href="/admin/inbox" className={buttonVariants({ size: "md", variant: "outline" })}>
        ← For you
      </Link>
      <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">{context.name ?? phone}</h1>
        <form action={finishTagAction}>
          <input type="hidden" name="phone" value={phone} />
          <Button type="submit" size="md">
            Done
          </Button>
        </form>
      </div>
      <Notices text={text} note={note} />
      <ChatScroll key={phone} count={messages.length + notes.length}>
        <Conversation messages={messages} notes={notes} showMoney={false} />
      </ChatScroll>
      {optedOut ? (
        <p className="mt-4 text-sm font-semibold text-notice">This customer replied STOP. They can&apos;t be texted until they reply START.</p>
      ) : isTwilioConfigured() ? (
        <ReplyForm key={`${phone}-${messages.filter((message) => message.kind === "reply" && message.sent_by === user.name).length}`} phone={phone} people={others} />
      ) : null}
      <NoteForm key={`note-${phone}-${notes.filter((row) => row.author === me).length}`} phone={phone} people={others} />
    </div>
    </AdminShell>
  );
}

function Notices({ text, note }: { text?: string; note?: string }) {
  const message = (text && RESULTS[text]) || (note && NOTE_RESULTS[note]);
  if (!message) return null;
  return (
    <p role="status" className={`mt-3 font-semibold ${text === "sent" || note === "tagged" || note === "saved" ? "text-lime" : "text-notice"}`}>
      {message}
    </p>
  );
}
