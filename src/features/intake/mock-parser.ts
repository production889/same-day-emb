import type {
  ClarifyingQuestion,
  IntakeAgent,
  IntakeInput,
  IntakeResult,
} from "@/domain/intake-agent";
import {
  missingEssentialFields,
  projectBriefSchema,
  type ArtworkStatus,
  type DecorationMethod,
  type EssentialBriefField,
  type ProjectBrief,
  type ServiceType,
} from "@/domain/project";

/**
 * Deterministic mock intake parser — SIMULATED functionality.
 *
 * This is keyword and pattern matching that runs in the browser. It is not an
 * AI model and must never be presented as one. It exists so the Phase 1
 * prototype can demonstrate the brief UI, and it implements the same
 * `IntakeAgent` interface the real server-side agent will.
 *
 * Rule: if the text does not clearly state something, the field stays null.
 */

interface ProductRule {
  pattern: RegExp;
  product: string;
}

// Order matters: more specific garments first.
const PRODUCT_RULES: readonly ProductRule[] = [
  { pattern: /\b(hats?|caps?|beanies?|snapbacks?|truckers?)\b/i, product: "Hats" },
  { pattern: /\bpolos?\b/i, product: "Polos" },
  { pattern: /\b(hoodies?|sweatshirts?|crewnecks?)\b/i, product: "Hoodies and sweatshirts" },
  { pattern: /\b(jackets?|vests?|outerwear)\b/i, product: "Jackets" },
  { pattern: /\b(t-?shirts?|tees?|shirts?)\b/i, product: "Shirts" },
  { pattern: /\b(aprons?)\b/i, product: "Aprons" },
  { pattern: /\b(scrubs?)\b/i, product: "Scrubs" },
  { pattern: /\b(stoles?|sashes)\b/i, product: "Stoles" },
  { pattern: /\b(tote bags?|totes?|bags?|backpacks?)\b/i, product: "Bags" },
  { pattern: /\b(uniforms?|workwear)\b/i, product: "Uniforms" },
  { pattern: /\b(patch(es)?)\b/i, product: "Patches" },
];

const PRODUCT_NOUN_SOURCE = PRODUCT_RULES.map((rule) =>
  rule.pattern.source.replace(/^\\b|\\b$/g, ""),
).join("|");

// "100 embroidered hats", "200 rush event shirts", "1,500 black cotton tees"
const QUANTITY_BEFORE_PRODUCT = new RegExp(
  `\\b(\\d{1,3}(?:,\\d{3})+|\\d{1,6})\\s+(?:[a-z-]+\\s+){0,4}?(?:${PRODUCT_NOUN_SOURCE}|pieces|pcs|units|items|garments)\\b`,
  "i",
);

const PLACEMENT_RULES: ReadonlyArray<{ pattern: RegExp; placement: string }> = [
  { pattern: /\bleft chest\b/i, placement: "Left chest" },
  { pattern: /\bright chest\b/i, placement: "Right chest" },
  { pattern: /\bfull back\b|\bon the back\b|\bback of\b/i, placement: "Back" },
  { pattern: /\bsleeves?\b/i, placement: "Sleeve" },
  { pattern: /\bfront panel\b|\bfront of the (hat|cap)\b/i, placement: "Front panel" },
  { pattern: /\bfull front\b|\bon the front\b|\bfront of\b/i, placement: "Front" },
];

function parseQuantity(text: string): number | null {
  const match = QUANTITY_BEFORE_PRODUCT.exec(text);
  if (!match?.[1]) return null;
  const quantity = Number.parseInt(match[1].replace(/,/g, ""), 10);
  return Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 100_000 ? quantity : null;
}

function parseProduct(text: string): string | null {
  return PRODUCT_RULES.find((rule) => rule.pattern.test(text))?.product ?? null;
}

function parseDecorationMethod(text: string): DecorationMethod | null {
  const embroidery = /\bembroider(y|ed|ing)?\b|\bstitch(ed|ing)?\b/i.test(text);
  const dtf = /\bdtf\b|\bdirect[- ]to[- ]film\b|\b(print(ed|ing)?|transfers?)\b/i.test(text);
  if (embroidery && !dtf) return "embroidery";
  if (dtf && !embroidery) return "dtf";
  return null; // not stated, or both mentioned: ask rather than guess
}

function parseArtwork(input: IntakeInput): ArtworkStatus | null {
  if (input.artworkFileCount > 0) return "attached";
  if (input.artworkProvidedLater) return "provide-later";
  const text = input.description;
  if (/\b(need|needs|want|create|design)\b[^.]{0,30}\b(a |new )?(logo|design|artwork)\b[^.]{0,20}\b(made|created|designed|help)\b/i.test(text)) {
    return "needs-design-help";
  }
  if (/\b(have|got|attached|with)\b[^.]{0,20}\b(logo|artwork|art|design|file|vector)\b/i.test(text)) {
    return "customer-has-artwork";
  }
  return null;
}

function parsePlacement(text: string): string | null {
  return PLACEMENT_RULES.find((rule) => rule.pattern.test(text))?.placement ?? null;
}

function parseBudget(text: string): string | null {
  const match = /\$\s?\d[\d,]*(\.\d{2})?(\s?(each|per (piece|shirt|hat|unit)|total|budget))?/i.exec(text);
  return match ? match[0].trim() : null;
}

function deriveServiceType(
  text: string,
  product: string | null,
  method: DecorationMethod | null,
): ServiceType | null {
  if (/\b(uniforms?|workwear|staff|crew|employees?)\b/i.test(text) && /\b(company|corporate|uniforms?)\b/i.test(text)) {
    return "corporate-uniforms";
  }
  if (/\b(event|conference|trade ?show|festival|tournament|merch(andise)?)\b/i.test(text)) {
    return "event-merchandise";
  }
  if (method === "embroidery") return "embroidery";
  if (method === "dtf") return "dtf-printing";
  if (product) return "custom-apparel";
  return null;
}

const QUESTION_PROMPTS: Record<EssentialBriefField, string> = {
  product: "What are we decorating? For example hats, polos, or shirts.",
  quantity: "How many pieces do you need?",
  decorationMethod: "Should this be embroidered or printed (DTF)? Not sure is fine too.",
  artwork: "Do you have artwork ready, or do you need help with a design?",
  requestedDate: "When do you need it in hand?",
  destinationZip: "What ZIP code is it going to?",
};

export function interpretWithMockParser(input: IntakeInput): IntakeResult {
  const description = input.description.trim().slice(0, 1000);
  const product = parseProduct(description);
  const decorationMethod = parseDecorationMethod(description);

  const brief: ProjectBrief = projectBriefSchema.parse({
    source: "mock-parser",
    status: "demo-preview",
    description,
    serviceType: deriveServiceType(description, product, decorationMethod),
    product,
    quantity: parseQuantity(description),
    decorationMethod,
    artwork: parseArtwork({ ...input, description }),
    placement: parsePlacement(description),
    requestedDate: input.requestedDate,
    requestedTimeOfDay: input.requestedTimeOfDay,
    destinationZip: input.destinationZip,
    fulfilment: /\bpick(ing)? ?up\b/i.test(description) ? "pickup" : null,
    budgetNote: parseBudget(description),
    specialRequirements: null,
  } satisfies ProjectBrief);

  const questions: ClarifyingQuestion[] = missingEssentialFields(brief).map((field) => ({
    field,
    prompt: QUESTION_PROMPTS[field],
  }));

  return { brief, questions, producedBy: "mock-parser" };
}

export const mockIntakeAgent: IntakeAgent = {
  interpret: interpretWithMockParser,
};
