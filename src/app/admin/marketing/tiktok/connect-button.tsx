"use client";

import { useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";

const noSubscribe = () => () => {};

/**
 * Waits for the page's script. Without it the browser sends the form itself, and the site's security policy then
 * blocks going on to TikTok, so the button would seem to do nothing.
 */
export function ConnectButton({ action, label }: { action: () => Promise<void>; label: string }) {
  const ready = useSyncExternalStore(noSubscribe, () => true, () => false);
  return (
    <form action={action}>
      <Button type="submit" size="md" disabled={!ready}>
        {label}
      </Button>
      <noscript>
        <p className="mt-2 text-sm text-notice">Turn on JavaScript to connect TikTok.</p>
      </noscript>
    </form>
  );
}
