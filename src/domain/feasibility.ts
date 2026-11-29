import type { ProjectBrief } from "./project";

/**
 * Feasibility engine contract — PLANNED, not implemented in Phase 1.
 *
 * The engine is deliberately separate from the language model. It is
 * deterministic, runs server-side against authoritative operational data, and
 * its output is a recommendation for a human reviewer, not a promise.
 */

export type FeasibilityVerdict =
  | "likely-feasible"
  | "feasible-with-changes"
  | "not-feasible"
  | "insufficient-information";

/** The inputs the engine will eventually weigh. */
export interface FeasibilityFactors {
  productionAvailability: FactorAssessment;
  equipment: FactorAssessment;
  productInventory: FactorAssessment;
  decorationLimits: FactorAssessment;
  setupTime: FactorAssessment;
  productionTime: FactorAssessment;
  geography: FactorAssessment;
  deliveryMethods: FactorAssessment;
  rushCharges: FactorAssessment;
  partnerReliability: FactorAssessment;
}

export interface FactorAssessment {
  status: "ok" | "constraint" | "blocker" | "unknown";
  /** Internal, staff-facing explanation. Never shown to customers verbatim. */
  note: string;
  /** Which system of record produced this, for auditability. */
  dataSource: string;
}

export interface FeasibilityAssessment {
  briefId: string;
  verdict: FeasibilityVerdict;
  factors: FeasibilityFactors;
  assessedAt: string;
  /** Always true: an assessment is input to human review, never a commitment. */
  requiresHumanApproval: true;
}

export interface FeasibilityEngine {
  assess(briefId: string, brief: ProjectBrief): Promise<FeasibilityAssessment>;
}
