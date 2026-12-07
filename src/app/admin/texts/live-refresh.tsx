"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Reloads the conversation every few seconds while the tab is open, so new texts show as they arrive. */
export function LiveRefresh({ seconds = 4 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      // Don't reload while the owner is typing a reply.
      const active = document.activeElement;
      if (active instanceof HTMLTextAreaElement && active.value.trim() !== "") return;
      router.refresh();
    }, seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
