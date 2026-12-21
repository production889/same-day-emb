"use client";

import { usePathname } from "next/navigation";

/** Back office pages a signed-out person sees. Every other /admin page has its own sidebar (src/app/admin/admin-shell.tsx). */
const SIGNED_OUT_ADMIN = ["/admin/sign-in", "/admin/welcome"];

/** True where the shared site header and footer step aside: the landing page and the signed-in back office. */
export function ownChrome(pathname: string): boolean {
  if (pathname === "/") return true;
  if (pathname !== "/admin" && !pathname.startsWith("/admin/")) return false;
  return !SIGNED_OUT_ADMIN.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/**
 * The landing page brings its own header and footer, and the back office its own sidebar, so the shared
 * ones step aside there. They are also left off anything printed, such as an order slip.
 */
export function HideOnHome({ children }: { children: React.ReactNode }) {
  return ownChrome(usePathname()) ? null : <div className="print:hidden">{children}</div>;
}

/** The page's first link. In the signed-in back office it jumps past the sidebar to the page itself. */
export function SkipLink({ className }: { className: string }) {
  const pathname = usePathname();
  const target = pathname !== "/" && ownChrome(pathname) ? "#admin-content" : "#main";
  return (
    <a href={target} className={className}>
      Skip to main content
    </a>
  );
}
