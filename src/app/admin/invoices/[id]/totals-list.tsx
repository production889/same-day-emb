import { formatCents, totals, type InvoiceDraft } from "@/domain/invoice";

/** What an invoice adds up to. `finalCents` is the total it was finalized with, once it was. */
export function TotalsList({ draft, finalCents = null }: { draft: Pick<InvoiceDraft, "items" | "taxTreatment" | "taxCents">; finalCents?: number | null }) {
  const sum = totals(draft);
  const total = finalCents ?? sum.totalCents;
  const tax = { none: "None on this invoice", added: formatCents(sum.taxCents), "in-quote": "As approved on the quote" };
  return (
    <dl className="mt-4 flex flex-col gap-2 text-sm tabular-nums">
      <div className="flex justify-between gap-4">
        <dt className="text-slate">Subtotal</dt>
        <dd className="font-semibold">{sum.subtotalCents === null ? "A price is missing" : formatCents(sum.subtotalCents)}</dd>
      </div>
      {sum.discountCents > 0 ? (
        <div className="flex justify-between gap-4">
          <dt className="text-slate">Discount</dt>
          <dd className="font-semibold">−{formatCents(sum.discountCents)}</dd>
        </div>
      ) : null}
      <div className="flex justify-between gap-4">
        <dt className="text-slate">Sales tax</dt>
        <dd className="text-right font-semibold">{draft.taxTreatment === null ? "Not chosen" : tax[draft.taxTreatment]}</dd>
      </div>
      <div className="flex justify-between gap-4 border-t border-line pt-3 text-lg">
        <dt className="font-semibold">Total</dt>
        <dd className="font-semibold">{total === null ? "Not known yet" : formatCents(total)}</dd>
      </div>
    </dl>
  );
}
