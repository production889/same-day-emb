"use client";

import { Button } from "@/components/ui/button";

/** Shows no stack trace or internal detail to visitors. */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-2xl px-5 py-24 md:px-8 md:py-32">
      <h1 className="display-type text-title">This page didn&apos;t load</h1>
      <p className="mt-6 text-lg leading-relaxed text-slate">
        Something went wrong on our side. Try again, and if it keeps happening, come back in a few minutes.
      </p>
      <Button size="xl" className="mt-10" onClick={reset}>
        Try again
      </Button>
    </div>
  );
}
