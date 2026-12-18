import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { requireStaff } from "@/server/auth";

import { signOutAction } from "../actions";

export const metadata: Metadata = { title: "For you" };
export const dynamic = "force-dynamic";

/** Where production staff land. Conversations they are tagged in will be listed here. */
export default async function InboxPage() {
  const user = await requireStaff();
  return (
    <div className="mx-auto max-w-4xl px-5 py-12 md:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display-type text-title">For you</h1>
          <p className="mt-2 text-slate">Signed in as {user.name}.</p>
        </div>
        <form action={signOutAction}>
          <Button type="submit" variant="outline" size="md">
            Sign out
          </Button>
        </form>
      </div>
      <p className="mt-8 rounded-2xl border border-line bg-charcoal p-6 text-slate">Nothing for you right now. Customer questions you are tagged in will show up here.</p>
    </div>
  );
}
