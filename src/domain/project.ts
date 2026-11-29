import { z } from "zod";

/**
 * The structured project brief — the contract between the intake agent, the
 * feasibility engine, operations review and the customer UI.
 *
 * Every field the customer has not supplied is `null`, never guessed.
 */

export const SERVICE_TYPES = [
  "embroidery",
  "dtf-printing",
  "custom-apparel",
  "event-merchandise",
  "corporate-uniforms",
  "specialty-decoration",
] as const;

export const DECORATION_METHODS = ["embroidery", "dtf"] as const;

export const ARTWORK_STATUSES = [
  "attached",
  "customer-has-artwork",
  "needs-design-help",
  "provide-later",
] as const;

export const FULFILMENT_PREFERENCES = ["delivery", "pickup"] as const;

export const TIME_OF_DAY = ["morning", "midday", "end-of-day"] as const;

/** Where a brief came from. The UI must label anything that is not "customer". */
export const BRIEF_SOURCES = ["mock-parser", "ai-intake-agent", "customer", "staff"] as const;

/**
 * A brief is only ever a request. None of these states means production has
 * been confirmed; firm commitments live on a Quote created after human review.
 */
export const BRIEF_STATUSES = [
  "draft",
  "demo-preview",
  "pending-review",
  "needs-information",
] as const;

export const usZipSchema = z
  .string()
  .trim()
  .regex(/^\d{5}(-\d{4})?$/, "Enter a 5-digit US ZIP code");

export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a YYYY-MM-DD date");

export const projectBriefSchema = z.object({
  source: z.enum(BRIEF_SOURCES),
  status: z.enum(BRIEF_STATUSES),
  description: z.string().min(1).max(1000),
  serviceType: z.enum(SERVICE_TYPES).nullable(),
  product: z.string().max(80).nullable(),
  quantity: z.number().int().positive().max(100_000).nullable(),
  decorationMethod: z.enum(DECORATION_METHODS).nullable(),
  artwork: z.enum(ARTWORK_STATUSES).nullable(),
  placement: z.string().max(80).nullable(),
  requestedDate: isoDateSchema.nullable(),
  requestedTimeOfDay: z.enum(TIME_OF_DAY).nullable(),
  destinationZip: usZipSchema.nullable(),
  fulfilment: z.enum(FULFILMENT_PREFERENCES).nullable(),
  budgetNote: z.string().max(120).nullable(),
  specialRequirements: z.string().max(500).nullable(),
});

export type ProjectBrief = z.infer<typeof projectBriefSchema>;
export type ServiceType = (typeof SERVICE_TYPES)[number];
export type DecorationMethod = (typeof DECORATION_METHODS)[number];
export type ArtworkStatus = (typeof ARTWORK_STATUSES)[number];
export type TimeOfDay = (typeof TIME_OF_DAY)[number];

/** Fields a reviewer needs before feasibility can be assessed at all. */
export const ESSENTIAL_BRIEF_FIELDS = [
  "product",
  "quantity",
  "decorationMethod",
  "artwork",
  "requestedDate",
  "destinationZip",
] as const satisfies ReadonlyArray<keyof ProjectBrief>;

export type EssentialBriefField = (typeof ESSENTIAL_BRIEF_FIELDS)[number];

export function missingEssentialFields(brief: ProjectBrief): EssentialBriefField[] {
  return ESSENTIAL_BRIEF_FIELDS.filter((field) => brief[field] === null);
}
