import Link from "next/link";
import { ArrowUpDown, CircleUserRound, Menu, Search } from "lucide-react";

import { LogoBadge } from "@/components/brand/logo";
import { ROLE_LABELS, landingFor } from "@/domain/staff";
import type { CurrentUser } from "@/server/auth";

import { signOutAction } from "../actions";
import { MobileMenu } from "../mobile-menu";
import type { AdminSection, NavItem } from "../nav-items";
import { ViewSwitch } from "../view-switch";
import { groupNavItems } from "./nav-groups";

/** The Arrange menu page (admin-shell.tsx names it too; written out here so the two frames don't import each other). */
const ARRANGE_MENU_PATH = "/admin/menu";

function isCurrent(item: NavItem, active: AdminSection | null): boolean {
  return item.section === active || (active === "inbox" && item.section === "quotes");
}

/**
 * The grouped sidebar list: the person's items in their own Arrange menu order, under group headings (a heading
 * repeats when their order splits a group). `place` keeps heading ids unique, as the list is drawn twice.
 */
function DecoNav({ items, active, place }: { items: NavItem[]; active: AdminSection | null; place: "side" | "menu" }) {
  return (
    <div className="flex flex-col gap-3 py-3">
      {groupNavItems(items).map((group) => (
        <section key={group.key} aria-labelledby={group.title ? `deco-nav-${place}-${group.key}` : undefined}>
          {group.title ? (
            <h2 id={`deco-nav-${place}-${group.key}`} className="deco-nav-heading">
              {group.title}
            </h2>
          ) : null}
          <ul>
            {group.items.map((item) => {
              const current = isCurrent(item, active);
              const Icon = item.icon;
              return (
                <li key={item.section}>
                  <Link href={item.href} aria-current={current ? "page" : undefined} className="deco-nav-link">
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                    <span className="flex-1">{item.label}</span>
                    {item.count !== null ? (
                      <span className="deco-count">
                        {item.count}
                        <span className="sr-only"> {item.countLabel}</span>
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function ArrangeLink({ active }: { active: AdminSection | null }) {
  return (
    <Link href={ARRANGE_MENU_PATH} aria-current={active === null ? "page" : undefined} className="deco-nav-link">
      <ArrowUpDown aria-hidden="true" className="size-4 shrink-0" />
      <span className="flex-1">Arrange menu</span>
    </Link>
  );
}

function SignOut({ className }: { className: string }) {
  return (
    <form action={signOutAction}>
      <button type="submit" className={className}>
        Sign out
      </button>
    </form>
  );
}

/**
 * The back office frame in the DecoNetwork-style view: a blue bar across the top and a white sidebar with the
 * sections in groups. It shows exactly the items the standard frame would (same role rules, counts and the
 * person's own order within each group) and decides nothing about access: every page still checks who is asking.
 */
export function DecoShell({ user, items, active, children }: { user: CurrentUser; items: NavItem[]; active: AdminSection | null; children: React.ReactNode }) {
  // The search box searches the Quotes queue, so it is there only for people who have Quotes.
  const searchesQuotes = items.some((item) => item.section === "quotes");
  const home = landingFor(user.role);

  return (
    <div className="deco-view min-h-screen">
      {/* Wide screens: the top bar across the page. */}
      <header className="deco-topbar sticky top-0 z-[45] hidden print:hidden lg:flex">
        <Link href={home} className="flex w-60 shrink-0 items-center gap-2.5 px-4">
          <LogoBadge className="size-8" />
          <span className="text-base font-semibold">Same Day EMB</span>
          <span className="sr-only">back office home</span>
        </Link>
        {searchesQuotes ? (
          <form method="get" action="/admin" role="search" aria-label="Search quotes" className="mx-2 flex min-w-0 flex-1 items-center">
            <label className="deco-topbar-search relative flex w-full items-center">
              <span className="sr-only">Search quotes</span>
              <Search aria-hidden="true" className="pointer-events-none absolute left-3 size-4" />
              <input type="search" name="q" maxLength={80} autoComplete="off" placeholder="Search quotes" />
            </label>
          </form>
        ) : (
          <span className="flex-1" />
        )}
        <div className="flex h-full items-stretch">
          <span className="deco-topbar-cell gap-2">
            <CircleUserRound aria-hidden="true" className="size-6" />
            <span className="flex flex-col leading-tight">
              <span className="text-sm font-semibold">
                <span className="sr-only">Signed in as </span>
                {user.name}
              </span>
              <span className="text-xs opacity-90">{ROLE_LABELS[user.role]}</span>
            </span>
          </span>
          <ViewSwitch current="deco" className="deco-topbar-cell h-full gap-2 text-sm font-medium hover:bg-white/15" />
          <SignOut className="deco-topbar-cell h-full text-sm font-medium hover:bg-white/15" />
          <Link href={home} className="deco-topbar-hub">
            Same Day OS
          </Link>
        </div>
      </header>

      {/* Narrow screens: the same bar with a menu that opens over the page. */}
      <div className="deco-topbar sticky top-0 z-[45] print:hidden lg:hidden">
        <div className="w-full">
          <MobileMenu
            summary={
              <>
                <span className="flex items-center gap-2.5">
                  <LogoBadge className="size-8" />
                  <span className="text-sm font-semibold">Same Day EMB</span>
                </span>
                <span className="flex min-h-10 items-center gap-2 rounded border border-white/60 px-3 text-sm font-medium">
                  <Menu aria-hidden="true" className="size-4" />
                  <span className="group-open:hidden">Menu</span>
                  <span className="hidden group-open:inline">Close</span>
                </span>
              </>
            }
          >
            <div className="deco-side flex flex-col pb-4">
              <nav aria-label="Back office sections">
                <DecoNav items={items} active={active} place="menu" />
              </nav>
              <div className="flex flex-col gap-1 border-t border-line pt-2">
                <ArrangeLink active={active} />
                <ViewSwitch current="deco" className="deco-nav-link w-full text-left" />
                <p className="px-4 pt-2 text-sm">
                  <span className="block font-medium">
                    <span className="sr-only">Signed in as </span>
                    {user.name}
                  </span>
                  <span className="block text-xs text-slate">{ROLE_LABELS[user.role]}</span>
                </p>
                <SignOut className="deco-nav-link w-full text-left" />
              </div>
            </div>
          </MobileMenu>
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="deco-side hidden print:hidden lg:block">
          <div className="sticky top-14 flex h-[calc(100vh-3.5rem)] flex-col">
            <nav aria-label="Back office sections" className="flex-1 overflow-y-auto">
              <DecoNav items={items} active={active} place="side" />
            </nav>
            <div className="border-t border-line py-2">
              <ArrangeLink active={active} />
            </div>
          </div>
        </aside>

        {/* tabIndex -1 so the skip link moves focus here, not only the scroll position. */}
        <div id="admin-content" tabIndex={-1} className="deco-content min-w-0 pb-20 outline-none print:pb-0">
          {children}
        </div>
      </div>
    </div>
  );
}
