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
export const primaryNav: readonly NavItem[] = [
  { label: "How It Works", href: "/#how-it-works" },
  { label: "Services", href: "/#services" },
  { label: "Our Network", href: "/#network" },
  { label: "For Businesses", href: "/#businesses" },
];

export const signInHref = "/sign-in";
export const startProjectHref = "/#start";

export const examplePrompts: readonly string[] = [
  "50 embroidered hats",
  "200 rush event shirts",
  "30 embroidered company polos",
  "Last-minute corporate merchandise",
];

export const descriptionPlaceholder =
  "I need 100 embroidered hats delivered to Los Angeles by tomorrow morning...";
