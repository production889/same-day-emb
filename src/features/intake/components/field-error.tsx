import { CircleAlert } from "lucide-react";

export function FieldError({ id, message }: { id: string; message: string | undefined }) {
  // The element stays mounted so screen readers announce changes to it.
  return (
    <p id={id} role="alert" className="mt-2 flex min-h-0 items-start gap-1.5 text-sm text-danger empty:mt-0">
      {message ? (
        <>
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>{message}</span>
        </>
      ) : null}
    </p>
  );
}
