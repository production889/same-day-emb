"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { shouldStickToNewest } from "./chat-position";

/**
 * The conversation is a box of its own that opens at the newest text, with the reply box right under it, so
 * nobody scrolls the whole page to reach either. Give it the phone number as its key, so each chat opens at
 * its own newest text.
 * New texts (the page reloads every few seconds) keep it at the newest one, unless someone has scrolled up
 * to read older texts: then it stays where they are.
 */
export function ChatScroll({ count, children }: { count: number; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const atNewest = useRef(true);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const remember = () => {
      atNewest.current = shouldStickToNewest(element);
    };
    // A picture has no height until it loads, which would push the newest text out of view.
    const settle = () => {
      if (atNewest.current) element.scrollTop = element.scrollHeight;
    };
    element.addEventListener("scroll", remember, { passive: true });
    element.addEventListener("load", settle, { capture: true });
    return () => {
      element.removeEventListener("scroll", remember);
      element.removeEventListener("load", settle, { capture: true });
    };
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (element && atNewest.current) element.scrollTop = element.scrollHeight;
  }, [count]);

  return (
    <div ref={box} tabIndex={0} role="region" aria-label="Conversation, newest at the bottom" className="mt-3 max-h-[max(12rem,calc(100dvh-28rem))] overflow-y-auto overscroll-contain pr-1 lg:max-h-[max(18rem,calc(100dvh-38rem))] lg:pr-3">
      {children}
    </div>
  );
}
