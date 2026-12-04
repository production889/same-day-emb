"use client";

import { Button } from "@/components/ui/button";

/** Opens the browser's print dialog for the order slip. */
export function PrintButton() {
  return (
    <Button type="button" size="md" onClick={() => window.print()}>
      Print order slip
    </Button>
  );
}
