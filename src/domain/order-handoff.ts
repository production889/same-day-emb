import { nextProofStep, type Asset, type Proof } from "@/domain/order-assets";
import type { OrderEstimate } from "@/domain/order-pricing";
import { findConflicts, isStale, itemizedSummary, openQuestions, type OrderState } from "@/domain/order-state";
import type { TimingResult } from "@/domain/deadline-terms";

/**
 * The staff view and the follow-up text, both written from the same order state (stage 4,
 * docs/ORDER_STATE.md), so the admin page, the summary and the follow-up can't disagree.
 */

export interface StaffView {
  revision: number;
  summary: string[];
  /** Values the customer or staff confirmed. */
  confirmed: string[];
  /** Values filled by a default or read without confirmation. */
  assumed: string[];
  openQuestions: string[];
  conflicts: string[];
  deadline: string | null;
  timing: string;
  estimate: { kind: OrderEstimate["kind"]; stale: boolean; rulesVersion: string; assumptions: string[] } | null;
  assets: string[];
  proofs: string[];
  reviewReasons: string[];
}

const FIELD_LABELS: Record<string, string> = {
  supply: "who supplies the garment",
  category: "what is being decorated",
  style: "garment style",
  color: "color",
  quantity: "quantity",
  sizes: "sizes",
  method: "embroidery or print",
  placements: "where the design goes",
  ownItemKind: "what their own item is",
  designSpot: "design spot",
  deadline: "deadline",
  fulfillment: "pickup or shipping",
  destinationZip: "delivery ZIP",
  forCompany: "company or personal",
};

function describeDeadline(state: OrderState): string | null {
  const terms = state.deadline.value;
  if (terms === null) return null;
  const parts = [`said: "${terms.said}"`];
  if (terms.latestAcceptable !== null) parts.push(`latest acceptable ${terms.latestAcceptable} (${terms.boundary ?? "boundary unclear"})`);
  parts.push(terms.firmness);
  if (terms.backup !== null) parts.push(`backup by ${terms.backup.latestAcceptable}`);
  parts.push(terms.timeZoneStated ? terms.timeZone : `${terms.timeZone} (assumed)`);
  return parts.join(", ");
}

function describeTiming(timing: TimingResult | null): string {
  if (timing === null) return "not checked";
  if (timing.status === "unconfirmed") return `unconfirmed: ${timing.reasons.join("; ")}`;
  return `${timing.status}: ready ${timing.earliestReady}, needed by ${timing.latestAcceptable}`;
}

export function staffView(state: OrderState, extras: { estimate: OrderEstimate | null; timing: TimingResult | null; assets: readonly Asset[]; proofs: readonly Proof[] }): StaffView {
  const confirmed: string[] = [];
  const assumed: string[] = [];
  for (const item of state.items) {
    for (const [field, fact] of Object.entries(item)) {
      if (typeof fact !== "object" || fact === null || !("status" in fact) || fact.value === null) continue;
      const line = `${item.id} ${FIELD_LABELS[field] ?? field}: ${JSON.stringify(fact.value)}${fact.said ? ` ("${fact.said}")` : ""}`;
      if (fact.status === "confirmed") confirmed.push(line);
      else if (fact.source === "default" || fact.source === "legacy" || fact.source === "assistant") assumed.push(`${line} [${fact.source}]`);
    }
  }
  return {
    revision: state.revision,
    summary: itemizedSummary(state),
    confirmed,
    assumed,
    openQuestions: openQuestions(state).map((question) => `${question.itemId ?? "order"}: ${FIELD_LABELS[question.field] ?? question.field}`),
    conflicts: findConflicts(state).map((conflict) => `${conflict.itemId ?? "order"}: ${conflict.detail}`),
    deadline: describeDeadline(state),
    timing: describeTiming(extras.timing),
    estimate:
      extras.estimate === null
        ? null
        : { kind: extras.estimate.kind, stale: isStale(state, extras.estimate), rulesVersion: extras.estimate.rulesVersion, assumptions: extras.estimate.assumptions },
    assets: extras.assets.map((asset) => `${asset.role} for ${asset.itemId ?? "whole order"}${asset.placement ? ` (${asset.placement})` : ""}, rev ${asset.revision}: ${asset.storedAt === null ? "NOT STORED" : "stored"}${asset.roleSource === "picture-reader" ? ", role guessed" : ""}`),
    proofs: extras.proofs.map((proof) => `${proof.kind} v${proof.version} ${proof.state}: ${nextProofStep(proof)}`),
    reviewReasons: extras.estimate?.reviewReasons.map((reason) => `${reason.code}${reason.itemId ? ` (${reason.itemId})` : ""}: ${reason.detail}`) ?? [],
  };
}

/**
 * The follow-up message body, from the order state only. It restates the itemised order and asks only for
 * what is still unknown, so it can't contradict the admin view or ask again for something already given.
 */
export function followUpText(state: OrderState, customerFirstName: string | null): string {
  const greeting = customerFirstName ? `Hi ${customerFirstName},` : "Hi,";
  const summary = itemizedSummary(state);
  const missing = [...new Set(openQuestions(state).map((question) => FIELD_LABELS[question.field] ?? question.field))];
  const conflicts = findConflicts(state);
  const lines = [greeting, "", "Here is your order as we have it:", ...summary.map((line) => `- ${line}`)];
  if (conflicts.length > 0) lines.push("", `A couple of details don't line up yet: ${conflicts.map((conflict) => conflict.detail).join("; ")}.`);
  if (missing.length > 0) lines.push("", `To finish your quote we still need: ${missing.join(", ")}.`);
  else if (conflicts.length === 0) lines.push("", "Does this look right? Reply to confirm and we'll finish your quote.");
  return lines.join("\n");
}
