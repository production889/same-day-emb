import type { InvoiceItem, Problem } from "@/domain/invoice";

/** The parts of a draft, in page order, for the links at its top. */
export const SECTIONS = { client: "Client", details: "Details", items: "Items", total: "Tax and total", preview: "Preview" } as const;
export type Section = keyof typeof SECTIONS;

export interface Place {
  section: Section;
  /** The id of what to fix. Null when there is nothing to type: a quote's pricing is changed on the quote. */
  target: string | null;
}

/** Where on the draft page a problem is fixed. Item fields are numbered by row, and only goods have rows. */
export function problemPlace(problem: Pick<Problem, "field" | "item">, items: Pick<InvoiceItem, "kind">[], fromQuote: boolean): Place {
  switch (problem.field) {
    case "customerName":
    case "customerEmail":
      return { section: "client", target: "client" };
    case "fulfillment":
    case "deadline":
    case "paymentTerms":
      return { section: "details", target: `field-${problem.field}` };
    case "dueDays":
      // Saving fills this in; there is no field for it.
      return { section: "details", target: null };
    case "tax":
      return { section: "total", target: fromQuote ? null : "field-chargeTax" };
    case "review":
      return { section: "preview", target: "field-review" };
    case "items":
      return { section: "items", target: "items" };
    default: {
      const item = problem.item === undefined ? undefined : items[problem.item];
      if (fromQuote || item?.kind !== "item") return { section: "items", target: fromQuote ? null : "items" };
      const row = items.slice(0, problem.item).filter((other) => other.kind === "item").length;
      return { section: "items", target: `field-${{ quantity: "qty", price: "price", style: "style" }[problem.field]}_${row}` };
    }
  }
}
