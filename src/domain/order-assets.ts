/**
 * Attachments and proofs for an order (stage 4, docs/ORDER_STATE.md). Pure code over records the caller
 * loads; nothing here sends or stores anything.
 *
 * A garment photo is never artwork. A preview is never an approved proof. A proof only counts as sent when
 * the delivery itself was confirmed, and after the customer asks for changes nobody asks them to approve
 * again until a revised proof addresses those changes.
 */

export const ASSET_ROLES = ["garment-photo", "reference", "artwork", "proof"] as const;
export type AssetRole = (typeof ASSET_ROLES)[number];

export interface Asset {
  id: string;
  role: AssetRole;
  /** Who said what this file is: the customer, staff, or the picture reader (a guess). */
  roleSource: "customer" | "staff" | "picture-reader";
  itemId: string | null;
  placement: string | null;
  revision: number;
  /** Where the file is stored, as checked when it was saved. Null means it was mentioned but never stored. */
  storedAt: string | null;
}

/** Artwork for an item: only a stored file marked as artwork for that item, never a photo of the garment. */
export function artworkFor(assets: readonly Asset[], itemId: string): Asset | null {
  return assets.filter((asset) => asset.role === "artwork" && asset.storedAt !== null && (asset.itemId === itemId || asset.itemId === null)).sort((a, b) => b.revision - a.revision)[0] ?? null;
}

/** Files the customer mentioned or the chat promised that were never stored: check storage before saying they are missing. */
export function unstoredAssets(assets: readonly Asset[]): Asset[] {
  return assets.filter((asset) => asset.storedAt === null);
}

// ---------------------------------------------------------------------------
// Proofs
// ---------------------------------------------------------------------------

export const PROOF_STATES = ["draft", "sent", "changes-requested", "revised", "approved"] as const;
export type ProofState = (typeof PROOF_STATES)[number];

export interface ProofEvent {
  at: string;
  type: "drafted" | "sent" | "changes-requested" | "revised" | "approved";
  /** For "sent": the delivery id from the text or email service. A promise to send is not a send. */
  deliveryId?: string | null;
  /** For "changes-requested": the customer's words, kept as said. */
  said?: string | null;
}

export interface Proof {
  id: string;
  itemId: string | null;
  /** "preview" is an approximate AI mockup; only a "proof" can be approved for production. */
  kind: "preview" | "proof";
  state: ProofState;
  version: number;
  /** Change requests not yet addressed by a revision. */
  openChanges: string[];
  history: ProofEvent[];
}

export function newProof(id: string, itemId: string | null, kind: Proof["kind"], at: string): Proof {
  return { id, itemId, kind, state: "draft", version: 1, openChanges: [], history: [{ at, type: "drafted" }] };
}

const ALLOWED: Record<ProofState, ReadonlyArray<ProofEvent["type"]>> = {
  draft: ["sent"],
  sent: ["changes-requested", "approved"],
  "changes-requested": ["revised", "changes-requested"],
  revised: ["sent"],
  approved: [],
};

export type ProofResult = { ok: true; proof: Proof } | { ok: false; proof: Proof; error: string };

/** Moves a proof on. Refuses steps that would skip the customer's objection or count an unsent proof as sent. */
export function advanceProof(proof: Proof, event: ProofEvent): ProofResult {
  if (!ALLOWED[proof.state].includes(event.type)) return { ok: false, proof, error: `a ${proof.state} proof cannot be ${event.type}` };
  const history = [...proof.history, event];
  switch (event.type) {
    case "sent":
      if (!event.deliveryId) return { ok: false, proof, error: "a proof is sent only when the delivery is confirmed" };
      return { ok: true, proof: { ...proof, state: "sent", history } };
    case "changes-requested":
      return { ok: true, proof: { ...proof, state: "changes-requested", openChanges: [...proof.openChanges, (event.said ?? "").trim() || "(changes not described yet)"], history } };
    case "revised":
      return { ok: true, proof: { ...proof, state: "revised", version: proof.version + 1, openChanges: [], history } };
    case "approved":
      if (proof.kind === "preview") return { ok: false, proof, error: "a preview is approximate and cannot be approved for production" };
      return { ok: true, proof: { ...proof, state: "approved", history } };
    default:
      return { ok: false, proof, error: "unknown proof event" };
  }
}

/** Whether the customer may be asked to approve this proof now. Never while their objection is unaddressed. */
export function mayAskForApproval(proof: Proof): boolean {
  return proof.kind === "proof" && proof.state === "sent" && proof.openChanges.length === 0;
}

/** What should happen next with a proof, for the assistant and the staff view. */
export function nextProofStep(proof: Proof): string {
  switch (proof.state) {
    case "draft":
      return "send the proof (it is not sent until delivery is confirmed)";
    case "sent":
      return proof.kind === "proof" ? "wait for the customer's approval or changes" : "this is a preview; a real proof is still needed before production";
    case "changes-requested":
      return `acknowledge and revise, or hand to a person: ${proof.openChanges.join("; ")}`;
    case "revised":
      return "send the revised proof";
    case "approved":
      return "approved for production";
  }
}
