"use client";

import type { FocusEvent, ReactNode } from "react";

/** Brings a focused control fully into view; browsers leave one that is only partly hidden where it is. */
function revealFocused(event: FocusEvent<HTMLDivElement>) {
  const region = event.currentTarget;
  const target = event.target;
  if (target === region || !(target instanceof HTMLElement)) return;
  const box = region.getBoundingClientRect();
  const control = target.getBoundingClientRect();
  if (control.left < box.left + region.clientLeft || control.right > box.left + region.clientLeft + region.clientWidth) {
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

/**
 * The white sheet around a listing's table. On a narrow screen the table scrolls sideways inside it; the sheet is
 * a labelled region that takes keyboard focus, so the arrow keys scroll it, and tabbing to a control in a hidden
 * or partly hidden column brings it into view.
 */
export function DecoSheet({ label, className = "deco-sheet", children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="region" aria-label={label} tabIndex={0} onFocus={revealFocused} className={`${className} overflow-x-auto`}>
      {children}
    </div>
  );
}
