"use client";

import { useEffect, useLayoutEffect, useRef } from "react";

import { shouldStickToNewest } from "./chat-position";

/**
 * On phones the conversation is a box of its own that opens at the newest text, with the reply box right
 * under it, so nobody scrolls the whole page to reach either. On wide screens it is the page's usual list.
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
    element.addEventListener("scroll", remember, { passive: true });
    return () => element.removeEventListener("scroll", remember);
  }, []);

  useLayoutEffect(() => {
    const element = box.current;
    if (element && atNewest.current) element.scrollTop = element.scrollHeight;
  }, [count]);

  return (
    <div ref={box} tabIndex={0} role="region" aria-label="Conversation, newest at the bottom" className="max-lg:mt-3 max-lg:max-h-[max(12rem,calc(100dvh-28rem))] max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:pr-1">
      {children}
    </div>
  );
}
