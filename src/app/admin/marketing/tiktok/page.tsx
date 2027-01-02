import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { businessToday } from "@/domain/pricing";
import { TIKTOK_NOTICES, TIKTOK_PERMISSIONS, TIKTOK_PROBLEMS } from "@/domain/tiktok";
import { requireOwner } from "@/server/auth";
import { readTikTok } from "@/server/tiktok";
import { tiktokApp, tiktokConnection, tiktokReturnUrl } from "@/server/tiktok-connection";

import { AdminShell } from "../../admin-shell";
import { shortDay } from "../../production-ui";
import { connectAction, disconnectAction } from "./actions";
import { ConnectButton } from "./connect-button";
import { DisconnectButton } from "./disconnect-button";

export const metadata: Metadata = { title: "TikTok connection" };
export const dynamic = "force-dynamic";

const card = "mt-6 rounded-xl border border-line bg-charcoal p-4";

/** Which account it is. Waits for TikTok on its own, so Disconnect is there even when TikTok is slow. */
async function Account() {
  const result = await readTikTok();
  const name = result.ok ? result.summary.name : (result.name ?? null);
  return (
    <>
      {name !== null ? (
        <p className="mt-3 text-sm break-words">
          <span className="font-semibold">{name}</span>. Check that this is the shop&apos;s account.
        </p>
      ) : (
        <p className="mt-3 text-sm text-notice">The account&apos;s name couldn&apos;t be read, so this page can&apos;t show which account is connected.</p>
      )}
      {!result.ok ? <p className="mt-2 text-sm text-notice">{TIKTOK_PROBLEMS[result.problem]}</p> : null}
    </>
  );
}

/** The owner connects or disconnects the shop's TikTok account. Everyone else only sees its numbers on Marketing. */
export default async function TikTokConnectionPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  await requireOwner();
  const { notice: name } = await searchParams;
  const notice = name !== undefined && Object.hasOwn(TIKTOK_NOTICES, name) ? TIKTOK_NOTICES[name as keyof typeof TIKTOK_NOTICES] : null;
  const ready = tiktokApp() !== null;
  const connection = await tiktokConnection();

  return (
    <AdminShell active="marketing">
      <div className="mx-auto max-w-3xl px-5 py-8 md:px-8 lg:py-10">
        <Link href="/admin/marketing" className="text-sm font-medium text-slate hover:text-foreground">
          ← Marketing
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">TikTok connection</h1>
        {notice ? (
          <p role="status" className={`mt-4 text-sm font-medium ${notice.good ? "text-foreground" : "text-notice"}`}>
            {notice.text}
          </p>
        ) : null}

        {connection !== null ? (
          <section aria-labelledby="account" className={card}>
            <h2 id="account" className="font-semibold">
              Connected account
            </h2>
            <p className="mt-1 text-sm text-slate">{`Connected ${shortDay(businessToday(connection.connectedAt))}.`}</p>
            {ready ? (
              <Suspense fallback={<p className="mt-3 text-sm text-slate">Asking TikTok which account this is…</p>}>
                <Account />
              </Suspense>
            ) : null}
            {connection.scopes.length > 0 ? (
              <dl className="mt-4 flex flex-col gap-2 text-sm">
                {TIKTOK_PERMISSIONS.map(({ scope, label }) => {
                  const allowed = connection.scopes.includes(scope);
                  return (
                    <div key={scope} className="flex flex-wrap justify-between gap-x-4">
                      <dt>{label}</dt>
                      <dd className={allowed ? "text-slate" : "text-notice"}>{allowed ? "Allowed" : "Not allowed"}</dd>
                    </div>
                  );
                })}
              </dl>
            ) : null}
            <div className="mt-5 flex flex-wrap gap-2">
              {ready ? <ConnectButton action={connectAction} label="Connect again" /> : null}
              <DisconnectButton action={disconnectAction} />
            </div>
          </section>
        ) : ready ? (
          <section aria-labelledby="connect" className={card}>
            <h2 id="connect" className="font-semibold">
              Not connected
            </h2>
            <p className="mt-2 text-sm text-slate">TikTok opens and asks you to sign in and agree. Use the shop&apos;s account. The site can read its name, totals and public videos. It can&apos;t post or change anything.</p>
            <div className="mt-4">
              <ConnectButton action={connectAction} label="Connect TikTok" />
            </div>
          </section>
        ) : null}

        {!ready ? (
          <section aria-labelledby="settings" className={card}>
            <h2 id="settings" className="font-semibold">
              The app&apos;s details are missing
            </h2>
            <p className="mt-2 text-sm text-slate">Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET to the site&apos;s settings in Vercel, for Production only, and redeploy. Both come from the shop&apos;s app on developers.tiktok.com.</p>
          </section>
        ) : null}

        <section aria-labelledby="app" className={card}>
          <h2 id="app" className="font-semibold">
            In the TikTok app
          </h2>
          <p className="mt-2 text-sm text-slate">Register this return address exactly, under Login Kit for web:</p>
          <p className="mt-1 font-mono text-sm break-all">{tiktokReturnUrl()}</p>
          <p className="mt-3 text-sm text-slate">TikTok has to approve the app first. To try it before that, use the app&apos;s sandbox and add the shop&apos;s account there as a target user.</p>
        </section>
      </div>
    </AdminShell>
  );
}
