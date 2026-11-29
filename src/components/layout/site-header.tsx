"use client";

import { Menu, X } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";

import { Logo } from "@/components/brand/logo";
import { buttonVariants } from "@/components/ui/button";
import { primaryNav, signInHref, startProjectHref } from "@/config/site";

export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const closeMenu = () => setMenuOpen(false);

  return (
    <header
      className="sticky top-0 z-40 border-b border-line/70 bg-ink/85 backdrop-blur-md"
      onKeyDown={(event) => {
        if (event.key === "Escape") closeMenu();
      }}
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-5 md:px-8">
        <Link href="/" aria-label="Same Day EMB home" className="rounded-md" onClick={closeMenu}>
          <Logo />
        </Link>

        <nav aria-label="Primary" className="hidden lg:block">
          <ul className="flex items-center gap-7">
            {primaryNav.map((item) => (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className="rounded-sm text-sm font-medium text-slate transition-colors hover:text-foreground"
                >
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-2 sm:gap-4">
          <Link
            href={signInHref}
            className="hidden rounded-sm text-sm font-medium text-slate transition-colors hover:text-foreground sm:inline"
          >
            Sign In
          </Link>
          <Link
            href={startProjectHref}
            className={`${buttonVariants({ size: "md" })} max-sm:hidden`}
            onClick={closeMenu}
          >
            Start a Project
          </Link>
          <button
            type="button"
            className="inline-flex size-10 items-center justify-center rounded-lg border border-line-strong text-foreground lg:hidden"
            aria-expanded={menuOpen}
            aria-controls={menuId}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <span className="sr-only">{menuOpen ? "Close menu" : "Open menu"}</span>
            {menuOpen ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
          </button>
        </div>
      </div>

      <nav
        id={menuId}
        aria-label="Mobile"
        hidden={!menuOpen}
        className="border-t border-line/70 bg-ink lg:hidden"
      >
        <ul className="mx-auto max-w-6xl px-5 py-3 md:px-8">
          {[...primaryNav, { label: "Sign In", href: signInHref }].map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={closeMenu}
                className="block rounded-md py-3 text-lg font-medium text-foreground"
              >
                {item.label}
              </Link>
            </li>
          ))}
          <li className="pt-3 pb-2 sm:hidden">
            <Link
              href={startProjectHref}
              onClick={closeMenu}
              className={`${buttonVariants({ size: "xl" })} w-full`}
            >
              Start a Project
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}
