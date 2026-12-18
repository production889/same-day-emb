import type { Metadata } from "next";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { dialable } from "@/domain/follow-up";
import { requireAdmin } from "@/server/auth";
import { customerForPhone } from "@/server/customer-links";
import { intakeAddress } from "@/server/gmail";
import { listCustomers } from "@/server/invoice-db";
import { agentStatus, getAgentSession } from "@/server/sms-agent";
import { copyTextPictures } from "@/server/texting";
import { countQuotesByStatus } from "@/server/db";
import { contextForPhone, listMessages, listTextContacts, listThreads, markThreadRead } from "@/server/sms-db";
import { isTwilioConfigured, ownerAlertPhone, shopTextNumber } from "@/server/twilio";

import { AdminTabs } from "../admin-tabs";
import { timestamp } from "../format";
import { pauseAgentAction, resumeAgentAction, startAgentAction, unlinkCustomerAction } from "./actions";
import { CustomerLinks } from "./customer-links";
import { LinkCustomerForm } from "./link-customer-form";
import { LiveRefresh } from "./live-refresh";
import { NewTextForm } from "./new-text-form";
import { ReplyForm } from "./reply-form";
import { RESULTS } from "./results";

export const metadata: Metadata = { title: "Texts" };
export const dynamic = "force-dynamic";

const cardClass = "rounded-2xl border border-line bg-charcoal p-6";

const KIND_LABELS: Record<string, string> = {
  "follow-up": "Follow-up",
  "quote-link": "Quote link",
  "payment-link": "Payment link",
  "invoice-link": "Invoice link",
  "payment-reminder": "Payment reminder",
  "ai-reply": "AI assistant",
  assistant: "Jr",
  reply: "Reply",
  "new-text": "New text",
};

/** Every text with customers on the shop's number, one conversation per number. */
export default async function TextsPage({ searchParams }: { searchParams: Promise<{ phone?: string; text?: string; ai?: string; new?: string; link?: string; profile?: string }> }) {
  await requireAdmin();
  const { phone: requested, text, ai, new: startNew, link, profile } = await searchParams;
  const composing = startNew !== undefined && isTwilioConfigured();
  const phone = requested && !composing ? dialable(requested) : null;
  const linking = phone !== null && link !== undefined;
  if (phone !== null) await markThreadRead(phone);
  // Pictures that weren't copied when the text came in (or came in before this existed) are copied now.
  if (phone !== null) {
    const missing = (await listMessages(phone)).filter((message) => message.direction === "in" && message.media_count > 0 && message.media_saved_at === null && message.twilio_sid);
    for (const message of missing.slice(-5)) await copyTextPictures(message.twilio_sid ?? "");
  }
  const [threads, counts, messages, context, contacts, owner, customers] = await Promise.all([
    listThreads(),
    countQuotesByStatus(),
    phone ? listMessages(phone) : Promise.resolve([]),
    phone ? contextForPhone(phone) : Promise.resolve(null),
    composing ? listTextContacts() : Promise.resolve([]),
    phone ? customerForPhone(phone) : Promise.resolve(null),
    linking ? listCustomers() : Promise.resolve([]),
  ]);
  const customer = owner?.customer ?? null;
  const customerEmail = customer?.email ?? context?.quoteEmail ?? null;
  const optedOut = phone ? (threads.find((thread) => thread.phone === phone)?.opted_out ?? false) : false;
  const aiState = phone ? await agentStatus(phone) : "none";
  const aiSession = phone ? await getAgentSession(phone) : null;
  const names = new Map(await Promise.all(threads.slice(0, 50).map(async (thread) => [thread.phone, (await contextForPhone(thread.phone)).name] as const)));

  return (
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <h1 className="display-type text-title">Texts</h1>
      <p className="mt-2 max-w-2xl text-slate">
        {isTwilioConfigured()
          ? `Texts with customers on the shop's number, ${shopTextNumber()}. ${ownerAlertPhone() ? "New replies are also texted to your phone." : ""}`
          : "Texting isn't set up yet. Once the Twilio settings are added, customer texts show up here."}
      </p>
      <AdminTabs active="texts" counts={counts} />

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <section aria-labelledby="threads-heading" className={cardClass}>
          <div className="flex items-center justify-between gap-3">
            <h2 id="threads-heading" className="font-semibold">
              Conversations
            </h2>
            {isTwilioConfigured() ? (
              <Link href="/admin/texts?new=1" aria-current={composing ? "page" : undefined} className={buttonVariants({ size: "md" })}>
                New text
              </Link>
            ) : null}
          </div>
          {threads.length === 0 ? (
            <p className="mt-3 text-sm text-slate">No texts yet.</p>
          ) : (
            <ul className="mt-3 flex flex-col divide-y divide-line">
              {threads.map((thread) => (
                <li key={thread.phone}>
                  <Link
                    href={`/admin/texts?phone=${encodeURIComponent(thread.phone)}`}
                    aria-current={thread.phone === phone ? "page" : undefined}
                    className={`block rounded-lg px-3 py-3 hover:bg-raised ${thread.phone === phone ? "bg-raised" : ""}`}
                  >
                    <span className="flex items-center justify-between gap-3">
                      <span className="font-semibold">{names.get(thread.phone) ?? thread.phone}</span>
                      {thread.unread > 0 ? (
                        <span className="inline-flex h-6 items-center rounded-full bg-lime px-2.5 text-xs font-semibold text-ink">{thread.unread} new</span>
                      ) : null}
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-slate">
                      {thread.last_direction === "out" ? "You: " : ""}
                      {thread.last_body || "(picture)"}
                    </span>
                    <span className="block text-xs text-slate">{timestamp(thread.last_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby={composing || phone !== null ? "thread-heading" : undefined} className={`${cardClass} ${composing ? "order-first lg:order-none" : ""}`}>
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
                {context?.name ?? customer?.name ?? customer?.company ?? phone}
              </h2>
              <p className="text-sm break-words text-slate">
                {[customer?.name && customer.company, phone, customerEmail].filter(Boolean).join(" · ")}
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
              <div className="mt-3 flex flex-wrap items-center gap-3">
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
                  <Link href={`/admin/texts?phone=${encodeURIComponent(phone)}&link=1`} className={buttonVariants({ size: "md" })}>
                    Link to customer
                  </Link>
                )}
              </div>
              {customer && customerEmail === null ? <p className="mt-2 text-sm text-slate">Add their email to the customer profile to open their emails from here.</p> : null}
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
              <LiveRefresh />
              <div className={`mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${aiState === "answering" ? "border-lime" : "border-line"}`}>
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
              {ai === "paused" ? <p className="mt-2 text-sm text-slate">AI paused for this customer.</p> : ai === "started" ? <p className="mt-2 text-sm text-slate">The AI will answer this customer&apos;s next text as a new quote.</p> : null}
              <ol className="mt-4 flex flex-col gap-3">
                {messages.map((message) => (
                  <li key={message.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${message.direction === "out" ? "self-end bg-lime/15" : "self-start bg-raised"}`}>
                    <p className="whitespace-pre-wrap break-words">{message.body}</p>
                    {message.sent_media.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {message.sent_media.map((path) => (
                          <a key={path} href={path} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={path} alt="Picture sent to the customer" className="max-h-64 w-auto max-w-full rounded-xl bg-white" />
                          </a>
                        ))}
                      </div>
                    ) : message.media_ids.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-2">
                        {message.media_ids.map((mediaId) => (
                          <a key={mediaId} href={`/admin/texts/pictures/${mediaId}`} target="_blank" rel="noreferrer">
                            {/* Served by this site to signed-in staff; next/image sets an inline style the CSP blocks. */}
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={`/admin/texts/pictures/${mediaId}`} alt="Picture the customer texted" className="max-h-64 w-auto max-w-full rounded-xl bg-white" />
                          </a>
                        ))}
                      </div>
                    ) : message.media_count > 0 ? (
                      <p className="mt-1 text-xs text-slate">
                        {message.media_count} attachment(s) {message.media_saved_at ? "that aren't pictures. Open them in the Twilio console." : "couldn't be loaded from Twilio yet. Reload in a minute."}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-slate">
                      {timestamp(message.created_at)}
                      {message.direction === "out" ? ` · ${KIND_LABELS[message.kind] ?? "Text"}${message.sent_by ? ` · ${message.sent_by}` : ""}${message.status === "failed" ? " · not delivered" : ""}` : ""}
                    </p>
                  </li>
                ))}
              </ol>
              {optedOut ? (
                <p className="mt-4 text-sm font-semibold text-notice">This customer replied STOP. They can&apos;t be texted until they reply START.</p>
              ) : isTwilioConfigured() ? (
                <>
                  {/* A sent reply starts a fresh form. A text coming in must not clear one being written. */}
                  <ReplyForm key={`${phone}-${messages.filter((message) => message.kind === "reply").length}`} phone={phone} />
                </>
              ) : null}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
