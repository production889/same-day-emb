import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getClient } from "@/server/assistant/oauth";
import { requireAdmin } from "@/server/auth";

import { Go } from "./go";

export const metadata: Metadata = { title: "Returning to your app" };
export const dynamic = "force-dynamic";

/** True when `target` is the registered address `registered`, plus the code, state and iss we added. */
function isSameRedirect(registered: string, target: URL): boolean {
  const base = new URL(registered);
  if (base.origin !== target.origin || base.pathname !== target.pathname) return false;
  return [...base.searchParams].every(([key, value]) => target.searchParams.get(key) === value);
}

/** Hands the browser back to the app, only to an address that app registered. */
export default async function CompletePage({ searchParams }: { searchParams: Promise<{ client?: string; to?: string }> }) {
  await requireAdmin();
  const { client: clientId, to } = await searchParams;
  const client = clientId ? await getClient(clientId) : null;
  let target: URL | null = null;
  try {
    target = to ? new URL(to) : null;
  } catch {
    target = null;
  }
  if (client === null || target === null || !client.redirect_uris.some((uri) => isSameRedirect(uri, target))) notFound();
  const href = target.toString();
  return (
    <div className="mx-auto max-w-md px-5 py-24 text-center md:px-8">
      <Go to={href} />
      <h1 className="display-type text-title">Returning to {client.name}…</h1>
      <p className="mt-4 text-slate">
        If nothing happens,{" "}
        <a href={href} className="font-semibold text-lime hover:underline">
          continue
        </a>
        .
      </p>
    </div>
  );
}
