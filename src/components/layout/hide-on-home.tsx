"use client";

import { usePathname } from "next/navigation";

/** The landing page brings its own header and footer, so the shared ones step aside there. */
export function HideOnHome({ children }: { children: React.ReactNode }) {
  return usePathname() === "/" ? null : <>{children}</>;
}
