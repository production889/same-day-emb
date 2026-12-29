import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Plus } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { hideAmounts } from "@/domain/production-view";
import { threadId, threadTitle, type ThreadKind } from "@/domain/team-messages";
import { requireStaff } from "@/server/auth";
import { listMessages, listThreads, markThreadRead, mayOpenThread, type ThreadSummary } from "@/server/team-messages";
import { listTaggable, personKey } from "@/server/team-notes";

import { AdminShell } from "../admin-shell";
import { timestamp } from "../format";
import { ChatScroll } from "../texts/chat-scroll";
import { LiveRefresh } from "../texts/live-refresh";
import { MessageForm } from "./message-form";
import { NewThreadForm } from "./new-thread-form";

export const metadata: Metadata = { title: "Messages" };
export const dynamic = "force-dynamic";

/**
 * Messages between people on the team: the whole shop, one-on-ones and groups. Open to the owner, the front
 * office and production. Production staff see dollar amounts hidden, as everywhere else.
 */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<{ thread?: string; new?: string; notice?: string }> }) {
  const user = await requireStaff();
  const me = personKey(user);
  const params = await searchParams;
  const starting = params.new !== undefined;
  const requested = threadId(params.thread);
  const show = (text: string) => (user.role === "production" ? hideAmounts(text) : text);

  let threads = await listThreads(me);
  const open = starting ? null : requested;
  if (open !== null) {
    if (!(await mayOpenThread(me, open))) redirect("/admin/messages");
    await markThreadRead(open, me);
    threads = threads.map((thread) => (thread.id === open ? { ...thread, unread: 0 } : thread));
  }
  const [messages, people] = await Promise.all([open === null ? Promise.resolve([]) : listMessages(open), starting ? listTaggable() : Promise.resolve([])]);
  const current = threads.find((thread) => thread.id === open) ?? null;
  const pane = starting || current !== null;

  return (
    <AdminShell active="messages">
      <div className="mx-auto max-w-6xl px-5 py-8 md:px-8 lg:py-10">
        <LiveRefresh seconds={4} />
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Messages</h1>
            <p className="mt-1 text-sm text-slate">Talk with the team. Customers never see these.</p>
          </div>
          <Link href="/admin/messages?new" className={buttonVariants({ size: "md" })}>
            <Plus aria-hidden="true" className="size-4" />
            New message
          </Link>
        </header>

        <div className="mt-6 grid gap-6 lg:grid-cols-[20rem_minmax(0,1fr)]">
          <nav aria-label="Conversations" className={pane ? "max-lg:hidden" : undefined}>
            <ul className="flex flex-col gap-2">
              {threads.map((thread) => (
                <li key={thread.id}>
                  <ThreadLink thread={thread} current={thread.id === open} show={show} />
                </li>
              ))}
            </ul>
          </nav>

          <section aria-label={starting ? "New message" : current ? threadTitle(current) : "Conversation"} className={`rounded-2xl border border-line bg-charcoal p-5 ${pane ? "" : "max-lg:hidden"}`}>
            {pane ? (
              <Link href="/admin/messages" className="text-sm font-semibold text-slate hover:text-foreground lg:hidden">
                ← All conversations
              </Link>
            ) : null}
            {starting ? (
              <>
                <h2 className="text-lg font-semibold max-lg:mt-3">New message</h2>
                <p className="mt-1 text-sm text-slate">Pick one person for a one-on-one, or more for a group.</p>
                <NewThreadForm people={people.filter((person) => person.key !== me)} />
              </>
            ) : current ? (
              <>
                <h2 className="text-lg font-semibold max-lg:mt-3">{threadTitle(current)}</h2>
                <p className="text-xs text-slate">{describe(current.kind, current.others)}</p>
                {params.notice === "empty" ? (
                  <p role="alert" className="mt-2 text-sm font-semibold text-notice">
                    Write a message first.
                  </p>
                ) : null}
                <ChatScroll key={current.id} count={messages.length}>
                  {messages.length === 0 ? (
                    <p className="py-6 text-sm text-slate">No messages yet. Say hello.</p>
                  ) : (
                    <ol className="flex flex-col gap-2">
                      {messages.map((message) => {
                        const mine = message.author === me;
                        return (
                          <li key={message.id} className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${mine ? "self-end bg-lime/15" : "self-start bg-raised"}`}>
                            <p className="whitespace-pre-wrap break-words">{show(message.body)}</p>
                            <p className="mt-1 text-xs text-slate">
                              {mine ? "You" : message.author_name} · {timestamp(message.created_at)}
                            </p>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </ChatScroll>
                <MessageForm thread={current.id} to={current.kind === "direct" ? threadTitle(current) : current.kind === "shop" ? "the whole shop" : "the group"} />
              </>
            ) : (
              <p className="text-sm text-slate">Pick a conversation, or start a new one.</p>
            )}
          </section>
        </div>
      </div>
    </AdminShell>
  );
}

function describe(kind: ThreadKind, others: string[]): string {
  if (kind === "shop") return "Everyone in the shop: the owner, the Integrator, the front office and production.";
  if (kind === "direct") return "Just the two of you.";
  return `You, ${others.join(", ")}`;
}

function ThreadLink({ thread, current, show }: { thread: ThreadSummary; current: boolean; show: (text: string) => string }) {
  return (
    <Link
      href={`/admin/messages?thread=${thread.id}`}
      aria-current={current ? "page" : undefined}
      className={`block rounded-2xl border p-4 hover:border-lime ${current ? "border-line-strong bg-raised" : thread.unread > 0 ? "border-lime bg-charcoal" : "border-line bg-charcoal"}`}
    >
      <span className="flex items-center justify-between gap-3">
        <span className="truncate font-semibold">{threadTitle(thread)}</span>
        {thread.unread > 0 ? (
          <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-lime px-2.5 text-xs font-semibold text-ink tabular-nums">
            {thread.unread}
            <span className="sr-only"> new</span>
          </span>
        ) : null}
      </span>
      {thread.last_body !== null ? (
        <span className="mt-1 line-clamp-2 block text-sm break-words">
          <span className="text-slate">{thread.last_from}:</span> {show(thread.last_body)}
        </span>
      ) : (
        <span className="mt-1 block text-sm text-slate">No messages yet</span>
      )}
    </Link>
  );
}
