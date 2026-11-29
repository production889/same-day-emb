"use client";

import { LoaderCircle } from "lucide-react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/** Submit button for the review form. A review takes up to a minute, so it shows that it is working. */
export function RunReviewButton() {
  const { pending } = useFormStatus();
  return (
    <div className="flex flex-col items-end gap-2">
      <Button type="submit" size="xl" disabled={pending}>
        {pending ? (
          <>
            <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />
            Reviewing chats…
          </>
        ) : (
          "Run review now"
        )}
      </Button>
      <p role="status" className="text-sm text-slate">
        {pending ? "This can take up to a minute. Keep this page open." : ""}
      </p>
    </div>
  );
}
