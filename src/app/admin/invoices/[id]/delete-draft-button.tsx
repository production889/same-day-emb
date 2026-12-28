"use client";

/**
 * Deletes an unsent draft after the browser asks "are you sure". Only drafts can be deleted; a finalized
 * invoice is voided instead, so Stripe keeps its record.
 */
export function DeleteDraftButton({ id, action, className }: { id: string; action: (formData: FormData) => Promise<void>; className: string }) {
  return (
    <form
      action={action}
      onSubmit={(event) => {
        if (!window.confirm("Delete this unsent draft for good? This can't be undone.")) event.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="confirm" value="yes" />
      <button type="submit" className={className}>
        Delete
      </button>
    </form>
  );
}
