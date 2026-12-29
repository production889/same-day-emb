"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Input } from "@/components/ui/input";

const WAIT_MS = 300;

/** Filters the conversation list as staff type. The search is in the address, so it stays while they open chats. */
export function ThreadSearch({ query, phone, show }: { query: string; phone: string | null; show: "all" | "unread" | "read" }) {
  const router = useRouter();
  const [typed, setTyped] = useState(query);
  const [asked, setAsked] = useState(query);
  const [shown, setShown] = useState(query);
  const wanted = typed.trim();

  // Sending a reply or going back can drop the search from the address: empty the box to match the list.
  if (query !== shown) {
    setShown(query);
    if (query === "" && wanted === asked) {
      setTyped("");
      setAsked("");
    }
  }

  useEffect(() => {
    if (wanted === asked) return;
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (phone !== null) params.set("phone", phone);
      if (wanted !== "") params.set("q", wanted);
      if (show !== "all") params.set("show", show);
      setAsked(wanted);
      router.replace(params.size > 0 ? `/admin/texts?${params}` : "/admin/texts", { scroll: false });
    }, WAIT_MS);
    return () => clearTimeout(timer);
  }, [wanted, asked, phone, show, router]);

  return (
    <form action="/admin/texts" method="get" role="search" onSubmit={(event) => event.preventDefault()} className="mt-4">
      <Input
        type="search"
        name="q"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        maxLength={80}
        placeholder="Search customers or texts"
        aria-label="Search customers or texts"
        autoComplete="off"
        className="h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground"
      />
    </form>
  );
}
