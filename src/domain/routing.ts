import type { FeasibilityAssessment } from "./feasibility";

/**
 * Production routing and review contracts — PLANNED, not implemented in
 * Phase 1. No partner routing exists yet; these types fix the shape so the
 * operations dashboard and backend can be built against them later.
 */

export type FacilityStatus = "active" | "onboarding" | "planned";

export interface ProductionFacility {
  id: string;
  /** Only verified facilities may ever be proposed for an assignment. */
  verified: boolean;
  status: FacilityStatus;
  kind: "same-day-emb-facility" | "partner";
}

export interface ProposedAssignment {
  briefId: string;
  facilityId: string;
  basedOn: FeasibilityAssessment;
  /** A proposal is inert until a staff member approves it. */
  state: "proposed" | "approved" | "rejected";
  decidedBy: string | null;
  decidedAt: string | null;
}

export interface ProductionRouter {
  propose(assessment: FeasibilityAssessment): Promise<ProposedAssignment[]>;
}

/** Actions that always require server-side checks and explicit human approval. */
export const HUMAN_APPROVAL_REQUIRED = [
  "authorize-payment",
  "issue-refund",
  "promise-delivery-deadline",
  "select-production-partner",
  "modify-production-capacity",
  "override-quoted-price",
  "make-contractual-guarantee",
] as const;

export type HumanApprovalAction = (typeof HUMAN_APPROVAL_REQUIRED)[number];
