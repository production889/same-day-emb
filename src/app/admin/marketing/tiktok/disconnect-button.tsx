"use client";

import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/** Off while it works: a second press would hide whether TikTok confirmed the first. */
function Submit() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="md" variant="outline" disabled={pending}>
      {pending ? "Disconnecting…" : "Disconnect"}
    </Button>
  );
}

export function DisconnectButton({ action }: { action: (formData: FormData) => Promise<void> }) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm("Disconnect TikTok? Its numbers stop showing on Marketing until it's connected again.")) event.preventDefault();
      }}
    >
      <input type="hidden" name="confirm" value="yes" />
      <Submit />
    </form>
  );
}
