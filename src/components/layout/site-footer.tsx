import Link from "next/link";

import { Logo } from "@/components/brand/logo";
import { primaryNav, signInHref, site } from "@/config/site";

export function SiteFooter() {
  return (
    <footer className="border-t border-line bg-ink">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-14 md:grid-cols-[1.4fr_1fr] md:px-8">
        <div>
          <Logo />
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-slate">
            {site.name} is a service of {site.parent}, based in {site.headquarters}.
          </p>
          <p className="mt-6 max-w-md rounded-lg border border-line px-4 py-3 text-sm leading-relaxed text-slate">
            <span className="font-semibold text-notice">Prototype build.</span> Forms on this site are
            demonstrations. They don&apos;t place orders, and nothing you enter is sent or stored.
          </p>
        </div>

        <nav aria-label="Footer">
          <ul className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
            {[...primaryNav, { label: "Sign In", href: signInHref }].map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="rounded-sm text-slate transition-colors hover:text-foreground">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
      <div className="mx-auto max-w-6xl px-5 pb-10 text-sm text-slate md:px-8">
        © 2026 {site.parent}. {site.tagline}
      </div>
    </footer>
  );
}
