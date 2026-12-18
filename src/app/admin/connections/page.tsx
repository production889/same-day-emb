import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { listAudit } from "@/server/assistant/audit";
import { listConnections } from "@/server/assistant/oauth";
import { SCOPES, isScope } from "@/server/assistant/scopes";
import { requireAdmin } from "@/server/auth";
import { countQuotesByStatus } from "@/server/db";
import { siteUrl } from "@/server/site-url";

import { AdminTabs } from "../admin-tabs";
import { timestamp } from "../format";
import { revokeConnectionAction } from "./actions";

export const metadata: Metadata = { title: "Assistants" };
export const dynamic = "force-dynamic";

/** The AI assistants connected to Same Day OS, what each may do, and everything they did. */
export default async function ConnectionsPage({ searchParams }: { searchParams: Promise<{ notice?: string; error?: string }> }) {
  await requireAdmin();
  const { notice, error } = await searchParams;
  const [counts, connections, log] = await Promise.all([countQuotesByStatus(), listConnections(), listAudit(200)]);

  return (
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <h1 className="display-type text-title">Assistants</h1>
      <p className="mt-2 max-w-2xl text-slate">
        ChatGPT, Claude and other AI assistants you connect to Same Day OS. Add <code className="text-foreground">{siteUrl()}/api/mcp</code> as a connector in the app, then allow it here when asked.
      </p>
      <AdminTabs active="assistants" counts={counts} />
      {notice === "revoked" ? (
        <p role="status" className="mt-4 font-semibold text-lime">
          Disconnected. That assistant can&apos;t do anything until you connect it again.
        </p>
      ) : null}
      {error === "request" ? (
        <p role="alert" className="mt-4 font-semibold text-danger">
          That connection request wasn&apos;t valid. Start connecting again from the app.
        </p>
      ) : null}

      <section aria-labelledby="connected-heading" className="mt-5 rounded-2xl border border-line bg-charcoal p-6">
        <h2 id="connected-heading" className="text-lg font-semibold">
          Connected
        </h2>
        {connections.length === 0 ? (
          <p className="mt-2 text-sm text-slate">No assistants connected yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line">
            {connections.map((connection) => (
              <li key={connection.grant_id} className="flex flex-wrap items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{connection.client_name}</p>
                  <p className="text-sm text-slate">
                    Connected {timestamp(connection.created_at)} · last used {connection.last_used_at ? timestamp(connection.last_used_at) : "never"}
                  </p>
                  <p className="mt-1 text-sm">{connection.scopes.filter(isScope).map((scope) => SCOPES[scope]).join(" · ")}</p>
                </div>
                <form action={revokeConnectionAction}>
                  <input type="hidden" name="grant" value={connection.grant_id} />
                  <Button type="submit" size="md" variant="outline">
                    Disconnect
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="log-heading" className="mt-5 overflow-x-auto rounded-2xl border border-line bg-charcoal p-6">
        <h2 id="log-heading" className="text-lg font-semibold">
          Activity
        </h2>
        <p className="mt-1 text-sm text-slate">Every call from an assistant, newest first (last 200).</p>
        {log.length === 0 ? (
          <p className="mt-3 text-sm text-slate">Nothing yet.</p>
        ) : (
          <table className="mt-3 w-full min-w-[40rem] text-left text-sm">
            <thead>
              <tr className="text-xs tracking-wider text-slate uppercase">
                <th className="py-2 pr-4 font-semibold">When</th>
                <th className="py-2 pr-4 font-semibold">Assistant</th>
                <th className="py-2 pr-4 font-semibold">Did</th>
                <th className="py-2 pr-4 font-semibold">On</th>
                <th className="py-2 font-semibold">Result</th>
              </tr>
            </thead>
            <tbody>
              {log.map((entry) => (
                <tr key={entry.id} className="border-t border-line">
                  <td className="py-2 pr-4 whitespace-nowrap">{timestamp(entry.at)}</td>
                  <td className="py-2 pr-4">{entry.client_name ?? (entry.surface === "oauth" ? "Sign-in" : "Unknown")}</td>
                  <td className="py-2 pr-4">{entry.action.replaceAll("_", " ")}</td>
                  <td className="py-2 pr-4">
                    {entry.target_id && /^[0-9a-f-]{36}$/.test(entry.target_id) && entry.action.includes("invoice") ? (
                      <a href={`/admin/invoices/${entry.target_id}`} className="text-lime hover:underline">
                        invoice
                      </a>
                    ) : (
                      ""
                    )}
                  </td>
                  <td className={`py-2 ${entry.outcome === "ok" || entry.outcome === "allowed" ? "" : "text-notice"}`}>{entry.outcome.replaceAll("_", " ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
