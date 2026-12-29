import type { OwnItemKind } from "@/domain/pricing";

/**
 * Customers often call a graduation stole a "sash", and the two have different price rules: a sash is $40 flat,
 * a stole follows the stole sheet. This decides which one a customer's item is from their own words, so a
 * graduation stole is never quoted the sash price. When it is not clear, the item gets no automatic price and
 * the chat asks once.
 */

/** How the customer said the item is worn, as the model read it. Null when they have not said. */
export const SASH_WORN = ["around-neck", "across-body"] as const;
export type SashWorn = (typeof SASH_WORN)[number];

/** Words that mean a graduation stole: the customer's own wording, not the model's. */
const GRADUATION_WORDS = /\b(grads?|graduat\w*|stoles?|class of|commencement|cap and gown)\b/i;

/** The one question the chat asks when it can't tell. Code checks for it, so keep the wording stable. */
export const SASH_QUESTION =
  "Quick question so I price it right: is it a graduation stole that hangs around the neck, or a sash worn across the body from one shoulder?";

export type SashDecision =
  /** Not a sash or stole: nothing to decide. */
  | { kind: "not-sash" }
  | { kind: "sash" }
  | { kind: "stole" }
  /** Not clear: no automatic price. `ask` is true when the chat has not asked yet. */
  | { kind: "unclear"; ask: boolean };

export function decideSashOrStole(input: {
  ownItemKind: OwnItemKind | null;
  worn: SashWorn | null;
  customerMessages: readonly string[];
  assistantMessages: readonly string[];
}): SashDecision {
  if (input.ownItemKind !== "sash" && input.ownItemKind !== "stole") return { kind: "not-sash" };
  const graduation = input.customerMessages.some((message) => GRADUATION_WORDS.test(message));
  const unclear = (): SashDecision => ({ kind: "unclear", ask: !input.assistantMessages.some((message) => message.includes(SASH_QUESTION)) });

  if (input.worn === "across-body") return graduation ? unclear() : { kind: "sash" };
  if (graduation || input.worn === "around-neck") return { kind: "stole" };
  return unclear();
}

/** The item kind to price with: a sash or stole that is not clear gets none, so no price is shown. */
export function pricedOwnItemKind(ownItemKind: OwnItemKind | null, decision: SashDecision): OwnItemKind | null {
  if (decision.kind === "not-sash") return ownItemKind;
  return decision.kind === "unclear" ? null : decision.kind;
}
