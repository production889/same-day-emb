"use client";

import { Button } from "@/components/ui/button";

export function DisconnectButton({ action }: { action: (formData: FormData) => Promise<void> }) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm("Disconnect TikTok? Its numbers stop showing on Marketing until it's connected again.")) event.preventDefault();
      }}
    >
      <input type="hidden" name="confirm" value="yes" />
      <Button type="submit" size="md" variant="outline">
        Disconnect
      </Button>
    </form>
  );
}
