"use client";

import { useEffect, useRef, useState } from "react";

import { centredScrollLeft, hiddenEdges } from "./tab-scroll";

/**
 * A row of tabs that scrolls sideways on narrow screens. It brings the selected tab into view and fades the
 * edge where more tabs are hidden. Without JavaScript it is a plain scrolling row.
 */
export function ScrollTabs({ label, children }: { label: string; children: React.ReactNode }) {
  const row = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ start: false, end: false });

  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const selected = element.querySelector<HTMLElement>('[aria-current="page"]');
    if (selected) element.scrollLeft = centredScrollLeft(element, selected.closest("li") ?? selected);
    const update = () => setEdges(hiddenEdges(element));
    update();
    element.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      element.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div className="relative -mx-5 mt-6 md:mx-0">
      <nav ref={row} aria-label={label} className="overflow-x-auto border-b border-line px-5 md:px-0">
        {children}
      </nav>
      {edges.start ? <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-ink to-transparent" /> : null}
      {edges.end ? <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-ink to-transparent" /> : null}
    </div>
  );
}
