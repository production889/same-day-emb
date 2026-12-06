"use client";

import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog for the slip on the page. */
export function PrintButton({ label = "Print order slip" }: { label?: string }) {
  return (
    <Button type="button" size="md" onClick={() => window.print()}>
      {label}
    </Button>
  );
}
