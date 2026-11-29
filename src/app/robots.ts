import type { MetadataRoute } from "next";

/** Prototype: disallow all crawling. Revisit at launch (docs/ROADMAP.md). */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
