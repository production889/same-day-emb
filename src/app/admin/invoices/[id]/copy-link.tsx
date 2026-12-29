"use client";

import { Check, Link2 } from "lucide-react";
import { useState } from "react";

/** Copies the customer's invoice link, to paste into a text, an email or a DM. */
export function CopyLink({ url, className }: { url: string; className: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <Check className="size-4" aria-hidden /> : <Link2 className="size-4" aria-hidden />}
      <span role="status">{copied ? "Link copied" : "Copy link"}</span>
    </button>
  );
}
