import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { isAdmin, isAdminConfigured } from "@/server/auth";

import { signInAction } from "../actions";

export const metadata: Metadata = { title: "Back office sign in" };

const ERRORS: Record<string, string> = {
  wrong: "That password isn't right.",
  limited: "Too many attempts. Wait 15 minutes and try again.",
};

export default async function AdminSignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isAdmin()) redirect("/admin");
  const { error } = await searchParams;
  const message = error ? ERRORS[error] : undefined;

  return (
    <div className="mx-auto max-w-md px-5 py-24 md:px-8">
      <h1 className="display-type text-title">Back office</h1>
      {isAdminConfigured() ? (
        <form action={signInAction} className="mt-8 flex flex-col gap-4">
          <label htmlFor="admin-password" className="text-sm font-semibold">
            Password
          </label>
          <Input
            id="admin-password"
            name="password"
            type="password"
            required
            autoComplete="current-password"
            aria-describedby={message ? "admin-password-error" : undefined}
            className="h-12 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base"
          />
          {message ? (
            <p id="admin-password-error" role="alert" className="text-sm text-danger">
              {message}
            </p>
          ) : null}
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="remember" value="yes" defaultChecked />
            Remember me on this device for 30 days
          </label>
          <Button type="submit" size="xl">
            Sign in
          </Button>
        </form>
      ) : (
        <p className="mt-6 leading-relaxed text-slate">
          No password is set yet. Add a line <code className="text-foreground">ADMIN_PASSWORD=</code> followed by a
          password of at least 12 characters to <code className="text-foreground">.env.local</code>, then restart
          the site.
        </p>
      )}
    </div>
  );
}
