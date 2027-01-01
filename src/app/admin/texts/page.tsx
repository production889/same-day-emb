import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { groupByDay } from "@/domain/day-groups";
import { dialable } from "@/domain/follow-up";
import { matchSnippet, readTextSearch } from "@/domain/text-search";
import { requireAdmin } from "@/server/auth";
import { customerForPhone } from "@/server/customer-links";
import { intakeAddress } from "@/server/gmail";
import { listCustomers } from "@/server/invoice-db";
import { agentStatus, getAgentSession } from "@/server/sms-agent";
import { listNotes, listTaggable, listTags, markTagSeen, openTagNames, personKey } from "@/server/team-notes";
import { copyMissingPictures } from "@/server/texting";
import { contextForPhone, isOptedOut, latestPictures, listMessages, listTextContacts, listThreads, markThreadRead, SEARCH_LIMIT, searchThreads, type FoundThread } from "@/server/sms-db";
import { isTwilioConfigured, ownerAlertPhone, shopTextNumber } from "@/server/twilio";

import { timestamp } from "../format";
import { pauseAgentAction, resumeAgentAction, startAgentAction, unlinkCustomerAction } from "./actions";
import { ChatScroll } from "./chat-scroll";
import { Conversation } from "./conversation";
import { CustomerLinks } from "./customer-links";
import { DaySection } from "./day-section";
import { LinkCustomerForm } from "./link-customer-form";
import { LiveRefresh } from "./live-refresh";
import { NewTextForm } from "./new-text-form";
import { NoteForm } from "./note-form";
import { ReplyForm } from "./reply-form";
import { NOTE_RESULTS, RESULTS } from "./results";
import { TagList } from "./tag-list";
import { ThreadSearch } from "./thread-search";
import { AdminShell } from "../admin-shell";

export const metadata: Metadata = { title: "Texts" };
export const dynamic = "force-dynamic";
/** Turning the AI back on can start a mockup, which is drawn after the page answers. */
export const maxDuration = 300;

type ReadFilter = "all" | "unread" | "read";
const READ_FILTERS: Array<{ value: ReadFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "unread", label: "Unread" },
  { value: "read", label: "Read" },
];

const cardClass = "rounded-xl border border-line bg-charcoal p-5 md:p-6";
/** On phones, the customer details, AI controls, tags and notes come after the messages and reply box. */
const DETAILS = "max-lg:order-2";

/** The name on the customer record with this number, as the open chat's heading shows it. */
async function customerName(phone: string): Promise<string | null> {
  const { customer } = await customerForPhone(phone);
  return customer?.name ?? customer?.company ?? null;
}

/** Every text with customers on the shop's number, one conversation per number. */
export default async function TextsPage({ searchParams }: { searchParams: Promise<{ phone?: string; text?: string; ai?: string; new?: string; link?: string; profile?: string; note?: string; q?: string; show?: string }> }) {
  const user = await requireAdmin();
  const me = personKey(user);
  const { phone: requested, text, ai, new: startNew, link, profile, note, q = "", show: requestedShow } = await searchParams;
  const show: ReadFilter = requestedShow === "unread" || requestedShow === "read" ? requestedShow : "all";
  const query = String(q).trim().slice(0, 80);
  const search = readTextSearch(query);
  /** Opening or closing a chat keeps the search and the read filter. */
  const listPath = (number?: string, filter: ReadFilter = show) => {
    const params = new URLSearchParams({ ...(number ? { phone: number } : {}), ...(search ? { q: query } : {}), ...(filter !== "all" ? { show: filter } : {}) });
    return params.size > 0 ? `/admin/texts?${params}` : "/admin/texts";
  };
  const composing = startNew !== undefined && isTwilioConfigured();
  const phone = requested && !composing ? dialable(requested) : null;
  const linking = phone !== null && link !== undefined;
  /** A chat (or a new text) is open: on phones it takes the whole page and the list steps aside. */
  const open = composing || phone !== null;
  if (phone !== null) await markThreadRead(phone);
  if (phone !== null) {
    await markTagSeen(phone, me);
    await copyMissingPictures(phone);
  }
  const [allThreads, messages, context, contacts, owner, customers, notes, tags, people, taggedNames, optedOut] = await Promise.all([
    search ? searchThreads(search) : listThreads().then((rows): FoundThread[] => rows.map((row) => ({ ...row, match: null }))),
    phone ? listMessages(phone) : Promise.resolve([]),
    phone ? contextForPhone(phone) : Promise.resolve(null),
    composing ? listTextContacts() : Promise.resolve([]),
    phone ? customerForPhone(phone) : Promise.resolve(null),
    linking ? listCustomers() : Promise.resolve([]),
    phone ? listNotes(phone) : Promise.resolve([]),
    phone ? listTags(phone) : Promise.resolve([]),
    phone ? listTaggable() : Promise.resolve([]),
    openTagNames(),
    phone ? isOptedOut(phone) : Promise.resolve(false),
  ]);
  // The open chat was just marked read; it stays in the list so it doesn't vanish while staff read it.
  const threads = show === "all" ? allThreads : allThreads.filter((thread) => thread.phone === phone || (show === "unread" ? thread.unread > 0 : thread.unread === 0));
  const unreadCount = allThreads.filter((thread) => thread.unread > 0).length;
  const others = people.filter((person) => person.key !== me);
  const customer = owner?.customer ?? null;
  const customerEmail = customer?.email ?? context?.quoteEmail ?? null;
  const aiState = phone ? await agentStatus(phone) : "none";
  const aiSession = phone ? await getAgentSession(phone) : null;
  const pictures = await latestPictures(threads.map((thread) => thread.phone));
  const names = new Map(await Promise.all(threads.slice(0, 50).map(async ({ phone: number }) => [number, (await contextForPhone(number)).name ?? (await customerName(number))] as const)));

  const threadRow = (thread: FoundThread) => (
    <Link
      href={listPath(thread.phone)}
      aria-current={thread.phone === phone ? "page" : undefined}
      className={`flex items-center gap-3 rounded-lg px-3 py-3 hover:bg-raised ${thread.phone === phone ? "bg-raised" : ""}`}
    >
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-3">
          <span className="font-semibold">{names.get(thread.phone) ?? thread.phone}</span>
          {thread.unread > 0 ? (
            <span className="inline-flex h-6 items-center rounded-full bg-lime px-2.5 text-sm font-semibold text-ink">{thread.unread} new</span>
          ) : null}
        </span>
        <span className="mt-0.5 block truncate text-sm text-slate">
          {(thread.match?.direction ?? thread.last_direction) === "out" ? "You: " : ""}
          {search && thread.match ? matchSnippet(thread.match.body, search.words) : thread.last_body || "(picture)"}
        </span>
        <span className="block text-sm text-slate">
          {timestamp(thread.match?.at ?? thread.last_at)}
          {taggedNames.has(thread.phone) ? <span className="font-semibold text-notice"> · waiting on {taggedNames.get(thread.phone)?.join(", ")}</span> : null}
        </span>
      </span>
      {pictures.has(thread.phone) ? (
        // Served by this site; next/image sets an inline style the CSP blocks.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={pictures.get(thread.phone)} alt="" loading="lazy" decoding="async" className="size-14 shrink-0 rounded-lg bg-white object-cover" />
      ) : null}
    </Link>
  );

  const heading = context?.name ?? customer?.name ?? customer?.company ?? phone;

  return (
    <AdminShell active="texts">
    <div className={`mx-auto max-w-6xl px-5 md:px-8 ${open ? "py-4 lg:py-6" : "py-8 lg:py-10"}`}>
      {/* With a chat open on a phone, the chat itself is the top of the page. */}
      <h1 className={`text-2xl font-semibold tracking-tight md:text-3xl ${open ? "max-lg:sr-only" : ""}`}>Texts</h1>
      <p className={`mt-1 max-w-2xl text-sm text-slate ${open ? "hidden" : ""}`}>
        {isTwilioConfigured()
          ? `Texts with customers on the shop's number, ${shopTextNumber()}. ${ownerAlertPhone() ? "New replies are also texted to your phone." : ""}`
          : "Texting isn't set up yet. Once the Twilio settings are added, customer texts show up here."}
      </p>

      <div className={`grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] ${open ? "lg:mt-5" : "mt-5"}`}>
        <section aria-labelledby="threads-heading" className={`${cardClass} ${open ? "max-lg:hidden" : ""}`}>
          <div className="flex items-center justify-between gap-3">
            <h2 id="threads-heading" className="font-semibold">
              Conversations
            </h2>
            {isTwilioConfigured() ? (
              <Link href="/admin/texts?new=1" aria-current={composing ? "page" : undefined} className={buttonVariants({ size: "md", variant: open || composing ? "outline" : "default" })}>
                New text
              </Link>
            ) : null}
          </div>
          <ThreadSearch query={query} phone={phone} show={show} />
          <nav aria-label="Show conversations" className="mt-3 inline-flex rounded-lg border border-line bg-raised/60 p-1 text-sm font-semibold">
            {READ_FILTERS.map(({ value, label }) => (
              <Link
                key={value}
                href={listPath(phone ?? undefined, value)}
                aria-current={show === value ? "page" : undefined}
                className={`inline-flex h-8 items-center gap-1.5 rounded-md px-3 ${show === value ? "bg-lime text-ink" : "text-slate hover:text-foreground"}`}
              >
                {label}
                {value === "unread" && unreadCount > 0 ? <span className={show === value ? "" : "text-lime"}>{unreadCount}</span> : null}
              </Link>
            ))}
          </nav>
          <p role="status" className={search ? "mt-3 text-sm text-slate" : "sr-only"}>
            {!search
              ? ""
              : threads.length === 0
                ? `Nothing matches “${query}”.`
                : threads.length === SEARCH_LIMIT
                  ? `The newest ${SEARCH_LIMIT} matches. Add a word to narrow it down.`
                  : `${threads.length} ${threads.length === 1 ? "conversation" : "conversations"} found`}
          </p>
          {threads.length === 0 ? (
            search ? null : (
              <p className="mt-3 text-sm text-slate">
                {show === "unread"
                  ? "No unread texts."
                  : show === "read"
                    ? "No read conversations."
                    : `No texts yet. Customer texts to the shop number show here.${isTwilioConfigured() ? " You can also start one with New text." : ""}`}
              </p>
            )
          ) : search ? (
            <ul className="mt-3 flex flex-col divide-y divide-line">
              {threads.map((thread) => (
                <li key={thread.phone}>{threadRow(thread)}</li>
              ))}
            </ul>
          ) : (
            <div className="mt-3 flex flex-col divide-y divide-line">
              {groupByDay(threads, (thread) => thread.last_at, new Date()).map(({ day, label, items }, index) => (
                <DaySection key={day} label={label} startOpen={index === 0} selected={phone} rows={items.map((thread) => ({ phone: thread.phone, unread: thread.unread, content: threadRow(thread) }))} />
              ))}
            </div>
          )}
        </section>

        <section
          aria-labelledby={open ? "thread-heading" : undefined}
          className={`${cardClass} ${open ? "max-lg:flex max-lg:flex-col max-lg:p-4" : ""}`}
        >
          {open ? (
            <Link href={listPath()} className="mb-3 inline-flex min-h-10 items-center gap-1.5 self-start text-sm font-semibold text-slate hover:text-foreground lg:hidden">
              <ArrowLeft aria-hidden="true" className="size-4" />
              All texts
            </Link>
          ) : null}
          {composing ? (
            <>
              <h2 id="thread-heading" className="text-lg font-semibold">
                New text
              </h2>
              <p className="text-sm text-slate">Sent from the shop&apos;s number, {shopTextNumber()}. Their reply comes back here.</p>
              <NewTextForm contacts={contacts} />
            </>
          ) : phone === null ? (
            <p className="text-slate">Choose a conversation.</p>
          ) : linking ? (
            <>
              <Link href={`/admin/texts?phone=${encodeURIComponent(phone)}`} className="text-sm font-semibold text-slate hover:text-lime">
                ← Back to the conversation
              </Link>
              <h2 id="thread-heading" className="mt-3 text-lg font-semibold">
                Who is {phone}?
              </h2>
              <p className="text-sm text-slate">
                {customer ? `Now: ${customer.name ?? customer.company ?? customer.email ?? "a customer with no name"}.` : (owner?.sharedBy ?? 0) > 1 ? `${owner?.sharedBy} customers have this number. Pick the right one.` : "This number isn't on a customer record yet."}
              </p>
              <LinkCustomerForm
                phone={phone}
                customers={customers.map(({ id, name, company, email, phone: number }) => ({ id, name, company, email, phone: number }))}
                suggested={{ name: customer ? "" : (context?.name ?? ""), email: customer ? "" : (context?.quoteEmail ?? "") }}
              />
              {owner?.linked ? (
                <form action={unlinkCustomerAction} className="mt-6 border-t border-line pt-5">
                  <input type="hidden" name="phone" value={phone} />
                  <Button type="submit" size="md" variant="outline">
                    Remove the link
                  </Button>
                </form>
              ) : null}
            </>
          ) : (
            <>
              <h2 id="thread-heading" className="text-lg font-semibold">
                {heading}
              </h2>
              <p className="text-sm break-words text-slate">
                {/* The number is only repeated here when the heading shows a name. */}
                {[customer?.name && customer.company, heading === phone ? null : phone, customerEmail].filter(Boolean).join(" · ")}
                {context?.quoteId ? (
                  <>
                    {" · "}
                    <Link href={`/admin/quotes/${context.quoteId}`} className="font-semibold text-lime hover:underline">
                      Their request
                    </Link>
                  </>
                ) : null}
                {context?.invoiceId ? (
                  <>
                    {" · "}
                    <Link href={`/admin/invoices/${context.invoiceId}`} className="font-semibold text-lime hover:underline">
                      Their invoice
                    </Link>
                  </>
                ) : null}
              </p>
              <div className={`mt-3 flex flex-wrap items-center gap-3 ${DETAILS}`}>
                <CustomerLinks email={customerEmail} instagram={customer?.instagram ?? null} mailbox={intakeAddress()} />
                {customer ? (
                  <>
                    <Link href={`/admin/customers/${customer.id}?phone=${encodeURIComponent(phone)}`} className={buttonVariants({ size: "md", variant: "outline" })}>
                      Customer profile
                    </Link>
                    <Link href={`/admin/texts?phone=${encodeURIComponent(phone)}&link=1`} className="text-sm font-semibold text-slate hover:text-lime hover:underline">
                      Not them?
                    </Link>
                  </>
                ) : (
                  <Link href={`/admin/texts?phone=${encodeURIComponent(phone)}&link=1`} className={buttonVariants({ size: "md", variant: "outline" })}>
                    Link to customer
                  </Link>
                )}
              </div>
              {customer && customerEmail === null ? <p className={`mt-2 text-sm text-slate ${DETAILS}`}>Add their email to the customer profile to open their emails from here.</p> : null}
              {profile === "linked" || profile === "unlinked" ? (
                <p role="status" className="mt-3 font-semibold text-lime">
                  {profile === "linked" ? "Customer linked." : "Link removed."}
                </p>
              ) : null}
              {text && RESULTS[text] ? (
                <p role="status" className={`mt-3 font-semibold ${text === "sent" ? "text-lime" : "text-notice"}`}>
                  {RESULTS[text]}
                </p>
              ) : null}
              {note && NOTE_RESULTS[note] ? (
                <p role="status" className={`mt-3 font-semibold ${note === "unknown" ? "text-notice" : "text-lime"}`}>
                  {NOTE_RESULTS[note]}
                </p>
              ) : null}
              <LiveRefresh />
              <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${DETAILS} ${aiState === "answering" ? "border-lime" : "border-line"}`}>
                <p>
                  {aiState === "answering" ? (
                    <span className="font-semibold text-lime">AI is answering this customer.</span>
                  ) : aiState === "paused" ? (
                    <span className="font-semibold">AI is paused{aiSession?.paused_reason === "owner" ? " because you replied" : aiSession?.paused_reason === "limit" ? " (long conversation)" : aiSession?.paused_reason === "stop" ? " (customer replied STOP)" : ""}. You&apos;re answering.</span>
                  ) : aiState === "finished" ? (
                    <span>The AI finished this request. You&apos;re answering from here.</span>
                  ) : (
                    <span className="text-slate">The AI isn&apos;t handling this customer.</span>
                  )}
                  {aiSession ? (
                    <>
                      {" "}
                      <Link href={`/admin/quotes/${aiSession.quote_id}`} className="font-semibold text-lime hover:underline">
                        Open the request
                      </Link>
                    </>
                  ) : null}
                </p>
                {aiState === "answering" ? (
                  <form action={pauseAgentAction}>
                    <input type="hidden" name="phone" value={phone} />
                    <Button type="submit" size="md" variant="outline">
                      Pause AI
                    </Button>
                  </form>
                ) : aiState === "paused" ? (
                  <form action={resumeAgentAction}>
                    <input type="hidden" name="phone" value={phone} />
                    <Button type="submit" size="md" variant="outline">
                      Turn AI back on
                    </Button>
                  </form>
                ) : !optedOut ? (
                  <form action={startAgentAction}>
                    <input type="hidden" name="phone" value={phone} />
                    <Button type="submit" size="md" variant="outline">
                      Let the AI take a new quote
                    </Button>
                  </form>
                ) : null}
              </div>
              {ai === "paused" ? <p className={`mt-2 text-sm text-slate ${DETAILS}`}>AI paused for this customer.</p> : ai === "started" ? <p className={`mt-2 text-sm text-slate ${DETAILS}`}>The AI will answer this customer&apos;s next text as a new quote.</p> : null}
              <div className={DETAILS}>
                <TagList phone={phone} tags={tags} me={me} />
              </div>
              <ChatScroll key={phone} count={messages.length + notes.length}>
                <Conversation messages={messages} notes={notes} showMoney />
              </ChatScroll>
              {optedOut ? (
                <p className="mt-4 text-sm font-semibold text-notice">This customer replied STOP. They can&apos;t be texted until they reply START.</p>
              ) : isTwilioConfigured() ? (
                <>
                  {/* Their own sent reply starts a fresh form. A text coming in, or a colleague's reply, must not clear one being written. */}
                  <ReplyForm key={`${phone}-${messages.filter((message) => message.kind === "reply" && message.sent_by === user.name).length}`} phone={phone} people={others} canInvoice />
                </>
              ) : null}
              <div className={DETAILS}>
                <NoteForm key={`note-${phone}-${notes.filter((row) => row.author === me).length}`} phone={phone} people={others} />
              </div>
            </>
          )}
        </section>
      </div>
    </div>
    </AdminShell>
  );
}
