"use client";

import { LoaderCircle } from "lucide-react";
import { useFormStatus } from "react-dom";

import { Button } from "@/components/ui/button";

/** A submit button that shows it is working, so a slow run is not pressed twice. */
export function WorkingButton({ label, working }: { label: string; working: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" size="md" disabled={pending}>
      {pending ? (
        <>
          <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
          {working}
        </>
      ) : (
        label
      )}
    </Button>
  );
}
