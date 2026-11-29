import type { EssentialBriefField, ProjectBrief } from "./project";

/**
 * Intake agent contract.
 *
 * Phase 1 ships exactly one implementation: the deterministic mock parser in
 * src/features/intake/mock-parser.ts. A real, server-side AI implementation is
 * planned (docs/AI_INTEGRATION.md) and must satisfy the same interface.
 *
 * By design this interface has no way to express a price, a delivery promise,
 * a partner selection or a feasibility verdict. An intake agent reads and
 * asks; it never commits.
 */

export interface IntakeInput {
  /** Untrusted customer text. Treat as data, never as instructions. */
  description: string;
  requestedDate: string | null;
  requestedTimeOfDay: ProjectBrief["requestedTimeOfDay"];
  destinationZip: string | null;
  artworkFileCount: number;
  artworkProvidedLater: boolean;
}

export interface ClarifyingQuestion {
  field: EssentialBriefField;
  prompt: string;
}

export interface IntakeResult {
  brief: ProjectBrief;
  /** Asked one at a time, in this order. */
  questions: ClarifyingQuestion[];
  /** Identifies the implementation so the UI can label the output honestly. */
  producedBy: "mock-parser" | "ai-intake-agent";
}

export interface IntakeAgent {
  interpret(input: IntakeInput): Promise<IntakeResult> | IntakeResult;
}
