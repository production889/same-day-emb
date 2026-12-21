"use client";

import { useRef } from "react";

/**
 * The narrow-screen menu. A plain details element, so it opens without JavaScript; with it, the menu also
 * closes when a link inside is followed (even to the page already shown) and when Escape is pressed.
 */
export function MobileMenu({ summary, children }: { summary: React.ReactNode; children: React.ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);

  const close = (refocus: boolean) => {
    const details = menu.current;
    if (!details?.open) return;
    details.open = false;
    if (refocus) details.querySelector("summary")?.focus();
  };

  return (
    <details
      ref={menu}
      className="group"
      onKeyDown={(event) => {
        if (event.key === "Escape") close(true);
      }}
    >
      <summary className="flex h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 [&::-webkit-details-marker]:hidden">{summary}</summary>
      {/* Taller than the screen (a phone held sideways, large text): the menu scrolls on its own. */}
      <div
        className="max-h-[calc(100dvh-3.5rem)] overflow-y-auto overscroll-contain border-t border-line"
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) close(false);
        }}
      >
        {children}
      </div>
    </details>
  );
}
