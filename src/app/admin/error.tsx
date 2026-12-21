"use client";

import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";

/** A back office page failed to load. No stack trace or internal detail is shown. */
export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-xl px-5 py-16 md:px-8">
      <h1 className="text-2xl font-semibold tracking-tight">This page didn&apos;t load</h1>
      <p role="alert" className="mt-3 text-slate">
        Something went wrong while loading it. Nothing was changed. Try again, and if it keeps happening, tell whoever looks after the site.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button size="md" onClick={reset}>
          Try again
        </Button>
        <Link href="/admin" className={buttonVariants({ size: "md", variant: "outline" })}>
          Back to quotes
        </Link>
      </div>
    </div>
  );
}
