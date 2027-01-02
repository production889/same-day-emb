import Link from "next/link";
import { ArrowUpDown, Menu } from "lucide-react";

import { LogoBadge } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS, landingFor } from "@/domain/staff";
import { currentUser, type CurrentUser } from "@/server/auth";

import { signOutAction } from "./actions";
import { DecoShell } from "./deco/deco-shell";
import { MobileMenu } from "./mobile-menu";
import { orderedNavItems, type AdminSection, type NavItem } from "./nav-items";
import { backOfficeView } from "./view";
import { ViewSwitch } from "./view-switch";

export type { AdminSection } from "./nav-items";

/** The page where each person puts their own sidebar items in the order they like. */
export const ARRANGE_MENU_PATH = "/admin/menu";

function NavList({ items, active }: { items: NavItem[]; active: AdminSection | null }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {items.map((item) => {
        const current = item.section === active || (active === "inbox" && item.section === "quotes");
        const Icon = item.icon;
        return (
          <li key={item.section}>
            <Link
              href={item.href}
              aria-current={current ? "page" : undefined}
              className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
                current ? "bg-raised text-foreground" : "text-slate hover:bg-raised/60 hover:text-foreground"
              }`}
            >
              <Icon aria-hidden="true" className={`size-4 ${current ? "text-foreground" : "text-slate"}`} />
              <span className="flex-1">{item.label}</span>
              {item.count ? (
                <span className="rounded-full bg-ink px-2 py-0.5 text-xs font-semibold text-foreground tabular-nums">
                  {item.count}
                  <span className="sr-only"> {item.countLabel}</span>
                </span>
              ) : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SignedIn({ user, arranging }: { user: CurrentUser; arranging: boolean }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3">
      <Link
        href={ARRANGE_MENU_PATH}
        aria-current={arranging ? "page" : undefined}
        className={`flex min-h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
          arranging ? "bg-raised text-foreground" : "text-slate hover:bg-raised/60 hover:text-foreground"
        }`}
      >
        <ArrowUpDown aria-hidden="true" className="size-4" />
        Arrange menu
      </Link>
      <ViewSwitch
        current="standard"
        className="flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-left text-sm font-medium text-slate transition-colors hover:bg-raised/60 hover:text-foreground"
      />
      <div className="flex items-center justify-between gap-3 px-3 pt-1">
        <p className="min-w-0 text-sm">
          <span className="block truncate font-medium">
            <span className="sr-only">Signed in as </span>
            {user.name}
          </span>
          <span className="block text-xs text-slate capitalize">{ROLE_LABELS[user.role]}</span>
        </p>
        <form action={signOutAction}>
          <Button type="submit" variant="ghost" size="sm" className="text-slate">
            Sign out
          </Button>
        </form>
      </div>
    </div>
  );
}

/**
 * The back office frame: app sections in a sidebar on wide screens, a menu bar on narrow ones. It decides
 * nothing about access: each page still checks who is asking before it renders this.
 */
export async function AdminShell({ active, children }: { active: AdminSection | null; children: React.ReactNode }) {
  const user = await currentUser();
  // Each person's own order. It only reorders the items their role already gives them.
  const items = user === null ? [] : (await orderedNavItems(user)).items;
  const arranging = active === null;
  // The DecoNetwork-style frame, for people who chose it. Same items, same order, same pages.
  if (user !== null && (await backOfficeView()) === "deco") {
    return (
      <DecoShell user={user} items={items} active={active}>
        {children}
      </DecoShell>
    );
  }

  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[15rem_minmax(0,1fr)]">
      {/* Wide screens: a fixed sidebar. */}
      <aside className="hidden border-r border-line bg-charcoal/60 print:hidden lg:block">
        <div className="sticky top-0 flex h-screen flex-col gap-6 px-3 py-6">
          <Link href={user === null ? "/admin/sign-in" : landingFor(user.role)} className="flex items-center gap-2.5 rounded-md px-3">
            <LogoBadge />
            <span className="text-sm font-semibold tracking-wide">Same Day EMB</span>
            <span className="sr-only">back office home</span>
          </Link>
          <nav aria-label="Back office sections" className="flex-1 overflow-y-auto">
            <NavList items={items} active={active} />
          </nav>
          {user ? <SignedIn user={user} arranging={arranging} /> : null}
        </div>
      </aside>

      {/* Narrow screens: a bar with a menu that opens over the page, above the floating sound button (z-40). */}
      <div className="sticky top-0 z-[45] border-b border-line bg-ink/95 backdrop-blur print:hidden lg:hidden">
        <MobileMenu
          summary={
            <>
              <span className="flex items-center gap-2.5">
                <LogoBadge />
                <span className="text-sm font-semibold tracking-wide">Same Day EMB</span>
              </span>
              <span className="flex min-h-10 items-center gap-2 rounded-lg border border-line-strong px-3 text-sm font-medium">
                <Menu aria-hidden="true" className="size-4" />
                <span className="group-open:hidden">Menu</span>
                <span className="hidden group-open:inline">Close</span>
              </span>
            </>
          }
        >
          <div className="flex flex-col gap-4 px-3 pt-3 pb-4">
            <nav aria-label="Back office sections">
              <NavList items={items} active={active} />
            </nav>
            {user ? <SignedIn user={user} arranging={arranging} /> : null}
          </div>
        </MobileMenu>
      </div>

      {/* tabIndex -1 so the skip link moves focus here, not only the scroll position. */}
      <div id="admin-content" tabIndex={-1} className="min-w-0 pb-20 outline-none print:pb-0">
        {children}
      </div>
    </div>
  );
}
