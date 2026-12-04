"use client";

import { usePathname } from "next/navigation";

/**
 * The landing page brings its own header and footer, so the shared ones step aside there. They are also
 * left off anything printed, such as an order slip.
 */
export function HideOnHome({ children }: { children: React.ReactNode }) {
  return usePathname() === "/" ? null : <div className="print:hidden">{children}</div>;
}
