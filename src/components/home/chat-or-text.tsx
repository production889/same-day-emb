"use client";

import { useSyncExternalStore, type ReactNode } from "react";

const noSubscribe = () => () => undefined;
const isResuming = () => new URLSearchParams(window.location.search).has("resume");

/**
 * Phones get the text button and computers get the chat. A follow-up link that reopens a chat
 * (?resume=<id>) shows the chat on phones too, so that customer can carry on where they stopped.
 */
export function ChatOrText({ text, chat }: { text: ReactNode; chat: ReactNode }) {
  const resuming = useSyncExternalStore(noSubscribe, isResuming, () => false);
  return (
    <>
      {resuming ? null : <div className="mx-auto mt-7 max-w-[41.5rem] text-center md:hidden">{text}</div>}
      <div className={`mx-auto mt-7 max-w-[41.5rem] ${resuming ? "" : "hidden md:block"}`}>{chat}</div>
    </>
  );
}
