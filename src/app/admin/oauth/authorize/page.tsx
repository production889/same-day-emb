import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { checkAuthorizeRequest } from "@/server/assistant/authorize";
import { SCOPES } from "@/server/assistant/scopes";
import { isAdmin } from "@/server/auth";

import { signInAction } from "../../actions";
import { decideAction } from "../actions";

export const metadata: Metadata = { title: "Connect an assistant" };
export const dynamic = "force-dynamic";

const PARAMS = ["client_id", "redirect_uri", "response_type", "code_challenge", "code_challenge_method", "scope", "state", "resource"] as const;

/**
 * The OAuth consent page. The owner signs in here if needed, sees which app is asking and where it will
 * be sent back, picks the permissions, and allows or denies.
 */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const raw = await searchParams;
  const params = Object.fromEntries(PARAMS.map((name) => [name, raw[name]]));
  const checked = await checkAuthorizeRequest(params);
  if ("redirect" in checked) redirect(checked.redirect);
  const query = new URLSearchParams(Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1]))).toString();

  if ("show" in checked) {
    return (
      <div className="mx-auto max-w-md px-5 py-24 md:px-8">
        <h1 className="display-type text-title">Can&apos;t connect</h1>
        <p className="mt-4 text-slate">{checked.show}</p>
      </div>
    );
  }
  const request = checked.ok;
  const returnHost = new URL(request.redirectUri).host;

  if (!(await isAdmin())) {
    return (
      <div className="mx-auto max-w-md px-5 py-24 md:px-8">
        <h1 className="display-type text-title">Sign in to connect</h1>
        <p className="mt-3 text-slate">
          <strong className="text-foreground">{request.client.name}</strong> wants to connect to Same Day OS. Sign in first.
        </p>
        {raw.signin ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger">
            {raw.signin === "limited" ? "Too many tries. Wait a few minutes." : "That password isn't right."}
          </p>
        ) : null}
        <form action={signInAction} className="mt-6 flex flex-col gap-4">
          <input type="hidden" name="next" value={`/admin/oauth/authorize?${query}`} />
          <label htmlFor="admin-password" className="text-sm font-semibold">
            Password
          </label>
          <Input id="admin-password" name="password" type="password" required autoComplete="current-password" className="h-12 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base" />
          <Button type="submit" size="xl">
            Sign in
          </Button>
        </form>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-5 py-16 md:px-8">
      <h1 className="display-type text-title">Connect {request.client.name}?</h1>
      <p className="mt-3 text-slate">
        An app calling itself <strong className="text-foreground">{request.client.name}</strong> wants to use Same Day OS for you. After you allow it, you&apos;ll be sent back to{" "}
        <strong className="text-foreground">{returnHost}</strong>. Only allow apps you started connecting yourself.
      </p>
      {raw.error === "no-scopes" ? (
        <p role="alert" className="mt-4 text-sm font-semibold text-danger">
          Tick at least one permission, or choose Deny.
        </p>
      ) : null}
      <form action={decideAction} className="mt-6 flex flex-col gap-5 rounded-2xl border border-line bg-charcoal p-6">
        {PARAMS.map((name) => (params[name] ? <input key={name} type="hidden" name={name} value={params[name]} /> : null))}
        <fieldset className="flex flex-col gap-3">
          <legend className="font-semibold">It may:</legend>
          {request.scopes.map((scope) => (
            <label key={scope} className="flex items-start gap-3 text-sm">
              <input type="checkbox" name="scopes" value={scope} defaultChecked className="mt-0.5 size-4" />
              <span>{SCOPES[scope]}</span>
            </label>
          ))}
        </fieldset>
        <p className="text-sm text-slate">It can never charge a card. Invoices it makes are drafts, and sending one always needs a code texted to you.</p>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" name="decision" value="allow" size="md">
            Allow
          </Button>
          <Button type="submit" name="decision" value="deny" size="md" variant="outline">
            Deny
          </Button>
        </div>
      </form>
      <Link href="/admin/connections" className={`${buttonVariants({ size: "md", variant: "ghost" })} mt-4`}>
        See connected assistants
      </Link>
    </div>
  );
}
