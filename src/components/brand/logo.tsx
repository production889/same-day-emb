import { cn } from "cn";

import logo from "@/assets/brand/same-day-embroidery-logo.png";

/** Where the Same Day Embroidery logo is served, for places that need its address. */
export const LOGO_SRC = logo.src;

/**
 * The Same Day Embroidery logo (the round badge with the cub). A plain img: next/image sets an inline
 * style, which the site's Content Security Policy blocks. Decorative where the name is written beside it.
 */
export function LogoMark({ className, alt = "" }: { className?: string; alt?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo.src} width={logo.width} height={logo.height} alt={alt} decoding="async" className={cn("h-9 w-auto", className)} />
  );
}

/** The logo on a white disc, so its brown lettering reads on the dark header and sidebar. */
export function LogoBadge({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-white", className)}>
      <LogoMark className="h-[88%]" />
    </span>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoBadge />
      <span className="display-type text-[1.05rem] leading-none tracking-[0.02em] whitespace-nowrap uppercase">
        Same Day EMB
      </span>
    </span>
  );
}
