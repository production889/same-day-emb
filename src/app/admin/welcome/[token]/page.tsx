import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MAX_STAFF_PASSWORD, MIN_STAFF_PASSWORD } from "@/domain/staff";
import { staffForSetupToken } from "@/server/staff-db";

import { choosePasswordAction } from "../../staff/actions";

export const metadata: Metadata = { title: "Choose your password", robots: { index: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  short: `Use at least ${MIN_STAFF_PASSWORD} characters.`,
  different: "The two passwords don't match.",
  limited: "Too many attempts. Wait 15 minutes and try again.",
};
const inputClass = "h-12 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base";

/** A new person, or someone whose password was reset, chooses their password from a private link. */
export default async function WelcomePage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ error?: string }> }) {
  const { token } = await params;
  const { error } = await searchParams;
  const person = /^[\w-]{20,100}$/.test(token) ? await staffForSetupToken(token) : null;
  if (person === null) {
    return (
      <div className="mx-auto max-w-md px-5 py-24 md:px-8">
        <h1 className="display-type text-title">Link not valid</h1>
        <p className="mt-6 leading-relaxed text-slate">This link was already used or has run out. Ask the owner for a new one.</p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-md px-5 py-24 md:px-8">
      <h1 className="display-type text-title">Hi {person.name}</h1>
      <p className="mt-4 text-slate">
        Choose a password. From then on, sign in with the username <span className="font-semibold text-foreground">{person.username}</span>.
      </p>
      <form action={choosePasswordAction} className="mt-8 flex flex-col gap-4">
        <input type="hidden" name="token" value={token} />
        <input type="text" name="username" value={person.username} autoComplete="username" readOnly hidden />
        <label className="flex flex-col gap-2 text-sm font-semibold">
          New password
          <Input name="password" type="password" required minLength={MIN_STAFF_PASSWORD} maxLength={MAX_STAFF_PASSWORD} autoComplete="new-password" className={inputClass} />
          <span className="font-normal text-slate">At least {MIN_STAFF_PASSWORD} characters. A few words together work well.</span>
        </label>
        <label className="flex flex-col gap-2 text-sm font-semibold">
          Type it again
          <Input name="again" type="password" required maxLength={MAX_STAFF_PASSWORD} autoComplete="new-password" className={inputClass} />
        </label>
        {error && ERRORS[error] ? (
          <p role="alert" className="text-sm text-danger">
            {ERRORS[error]}
          </p>
        ) : null}
        <Button type="submit" size="xl">
          Save and sign in
        </Button>
      </form>
    </div>
  );
}
