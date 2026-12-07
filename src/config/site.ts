/**
 * Site-wide copy and navigation. Change wording here, not in components.
 *
 * Copy rule (see docs/SECURITY.md, "Claims"): never state a guaranteed
 * timeline, partner count, coverage area, price or capability here unless
 * operations has verified it.
 */

export const site = {
  name: "Same Day EMB",
  parent: "Same Day Embroidery",
  headquarters: "San Bernardino, California",
  eyebrow: "The rush production network",
  headline: ["Need it made fast?", "We'll figure it out."],
  supporting:
    "Embroidery, printing, and custom decoration. Tell us what you need and when you need it. We'll handle the rest.",
  tagline: "Your deadline. Our problem.",
  description:
    "Same Day EMB is a rush-decoration and fulfillment service for embroidery, DTF printing, and custom apparel. Describe your project and deadline, and we coordinate the rest.",
} as const;

export interface NavItem {
  label: string;
  href: string;
}

/**
 * These point at homepage sections for now. Milestone 4 adds the full pages;
 * switch each href to its route (see docs/ARCHITECTURE.md, route map).
 */
export const primaryNav: readonly NavItem[] = [{ label: "Services", href: "/#services" }];

/** Staff sign-in for the back office. There are no customer accounts. */
export const signInHref = "/admin/sign-in";
export const startProjectHref = "/#start";

export const examplePrompts: readonly string[] = [
  "50 embroidered hats",
  "200 rush event shirts",
  "30 embroidered company polos",
  "Last-minute corporate merchandise",
];

/** Landing page copy, from the approved design. */
export const landing = {
  wordmark: "Same Day",
  headerNote: "Embroidery & Print",
  eyebrow: "Custom embroidery & printed apparel",
  headline: ["What do you need", "made—and when?"],
  supporting: "A quick question. A big idea. A last-minute deadline. Start here.",
  composerPlaceholder: "I need 50 shirts with my logo for an event next Friday...",
  assurance: "AI-assisted, human-backed. Pricing and turnaround confirmed by our team.",
  promises: ["Rush options available", "Proof before production", "Real people, real craft"],
  galleryTitle: "Good things. Made yours.",
  galleryNote: "From first stitch to final print.",
  footerLine: "Small details. Big impression.",
  /** The shop's text line, from the owner. `textHref` opens the phone's messaging app. */
  textNumber: "909-264-4894",
  textHref: "sms:+19092644894",
  /**
   * The AI quote line: the shop's Twilio number. On phones the hero shows a button that opens the
   * messaging app with a message filled in; a text that mentions a quote starts the AI quote agent.
   */
  quoteTextNumber: "(877) 774-8398",
  quoteTextHref: `sms:+18777748398?&body=${encodeURIComponent("Hi! I'd like an instant quote.")}`,
  quoteTextButton: "Text us for an instant quote",
  quoteTextNote: "Opens your messages. Our AI assistant replies and a person reviews every quote. Msg & data rates may apply. Reply STOP to opt out.",
  /**
   * Shown under every phone box in the chat. Texting customers needs their agreement, and this should
   * match the opt-in described to Twilio in the toll-free verification. Owner to confirm the wording.
   */
  smsConsent: "By adding your number, you agree to get texts from Same Day Embroidery about your order. Msg & data rates may apply. Reply STOP to opt out.",
} as const;

/** Suggested prompts under the composer. Each one starts the conversation with `message`. */
export const starterPrompts: ReadonlyArray<{ label: string; message: string }> = [
  { label: "Get a quote", message: "I'd like to get a quote." },
  { label: "Can you meet my deadline?", message: "Can you meet my deadline?" },
  { label: "Explore services", message: "What services do you offer?" },
];

export const descriptionPlaceholder =
  "I need 100 embroidered hats delivered to Los Angeles by tomorrow morning...";
