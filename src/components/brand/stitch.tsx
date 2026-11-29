import { cn } from "cn";

/**
 * A running stitch: the one decorative device on the site. Used as a section
 * rule, and once, animated, under the hero headline.
 */
export function StitchRule({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cn("stitch-rule text-line-strong", className)} />;
}

/** Sews itself in once on page load. Static when reduced motion is requested. */
export function StitchUnderline({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("stitch-rule stitch-rule-bold animate-sew block text-lime", className)}
    />
  );
}
