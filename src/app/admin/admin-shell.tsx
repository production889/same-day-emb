import Link from "next/link";
import { BadgeDollarSign, Boxes, Compass, Factory, FileText, Inbox, LayoutDashboard, MessageCircle, MessageSquare, MessagesSquare, Menu, PenTool, Receipt, Shirt, Tags, UserCog, Users, Video } from "lucide-react";

import { LogoMark } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";
import { ROLE_LABELS, isLeadershipRole, landingFor } from "@/domain/staff";
import { currentUser, type CurrentUser } from "@/server/auth";
import { countDigitizing } from "@/server/digitizing-db";
import { countQuotesByStatus } from "@/server/db";
import { countUnansweredTexts } from "@/server/sms-db";
import { listThreads } from "@/server/team-messages";
import { personKey, taggedConversations } from "@/server/team-notes";

import { signOutAction } from "./actions";
import { MobileMenu } from "./mobile-menu";

/** Which sidebar item a page belongs to. */
export type AdminSection = "today" | "floor" | "digitizing" | "marketing" | "quotes" | "inbox" | "messages" | "invoices" | "customers" | "texts" | "blanks" | "inventory" | "pricing" | "spend" | "staff" | "review" | "eos";

interface NavItem {
  section: AdminSection;
  href: string;
  label: string;
  icon: typeof FileText;
  /** A number shown beside the label, or null, and what it counts for screen readers. */
  count: number | null;
  countLabel?: string;
}

const MARKETING: NavItem = { section: "marketing", href: "/admin/marketing", label: "Marketing", icon: Video, count: null };

/** The sidebar's items for this person. Production staff only answer conversations they are tagged in; digitizers only see digitizing, and marketing only marketing. */
async function navItems(user: CurrentUser): Promise<NavItem[]> {
  if (user.role === "digitizer") {
    return [{ section: "digitizing", href: "/admin/digitizing", label: "Digitizing", icon: PenTool, count: await countDigitizing(user), countLabel: "to do" }];
  }
  if (user.role === "marketing") return [MARKETING];
  const [waiting, unreadThreads] = await Promise.all([
    taggedConversations(personKey(user)).then((rows) => rows.length),
    listThreads(personKey(user)).then((rows) => rows.filter((row) => row.unread > 0).length),
  ]);
  const messages: NavItem = { section: "messages", href: "/admin/messages", label: "Messages", icon: MessageCircle, count: unreadThreads, countLabel: "with new messages" };
  if (user.role === "production") {
    return [
      { section: "inbox", href: "/admin/inbox", label: "For you", icon: Inbox, count: waiting, countLabel: "conversations waiting" },
      messages,
      { section: "floor", href: "/admin/floor", label: "Production floor", icon: Factory, count: null },
    ];
  }
  const [counts, unanswered, digitizing] = await Promise.all([countQuotesByStatus(), countUnansweredTexts(), countDigitizing(user)]);
  const items: NavItem[] = [
    ...(isLeadershipRole(user.role) ? [{ section: "eos", href: "/admin/eos", label: "The Big Picture", icon: Compass, count: null } satisfies NavItem] : []),
    { section: "today", href: "/admin/today", label: "Today", icon: LayoutDashboard, count: null },
    { section: "quotes", href: "/admin", label: "Quotes", icon: FileText, count: counts["awaiting-approval"], countLabel: "awaiting approval" },
    { section: "floor", href: "/admin/floor", label: "Production floor", icon: Factory, count: null },
    { section: "digitizing", href: "/admin/digitizing", label: "Digitizing", icon: PenTool, count: digitizing, countLabel: "to send or review" },
    MARKETING,
    { section: "invoices", href: "/admin/invoices", label: "Invoices", icon: Receipt, count: null },
    { section: "customers", href: "/admin/customers", label: "Customers", icon: Users, count: null },
    { section: "texts", href: "/admin/texts", label: "Texts", icon: MessageSquare, count: unanswered, countLabel: "waiting for a reply" },
    messages,
    { section: "blanks", href: "/admin/blanks", label: "Blanks", icon: Shirt, count: null },
    { section: "inventory", href: "/admin/inventory", label: "Inventory", icon: Boxes, count: null },
    { section: "pricing", href: "/admin/pricing", label: "Pricing", icon: Tags, count: null },
  ];
  if (user.role === "owner") {
    items.push(
      { section: "spend", href: "/admin/spend", label: "API spend", icon: BadgeDollarSign, count: null },
      { section: "staff", href: "/admin/staff", label: "Staff", icon: UserCog, count: null },
      { section: "review", href: "/admin/review", label: "Conversation review", icon: MessagesSquare, count: null },
    );
  }
  return items;
}

function NavList({ items, active }: { items: NavItem[]; active: AdminSection }) {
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

function SignedIn({ user }: { user: CurrentUser }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-3 pt-4">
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
  );
}

/**
 * The back office frame: app sections in a sidebar on wide screens, a menu bar on narrow ones. It decides
 * nothing about access: each page still checks who is asking before it renders this.
 */
export async function AdminShell({ active, children }: { active: AdminSection; children: React.ReactNode }) {
  const user = await currentUser();
  const items = user === null ? [] : await navItems(user);

  return (
    <div className="lg:grid lg:min-h-screen lg:grid-cols-[15rem_minmax(0,1fr)]">
      {/* Wide screens: a fixed sidebar. */}
      <aside className="hidden border-r border-line bg-charcoal/60 print:hidden lg:block">
        <div className="sticky top-0 flex h-screen flex-col gap-6 px-3 py-6">
          <Link href={user === null ? "/admin/sign-in" : landingFor(user.role)} className="flex items-center gap-2.5 rounded-md px-3">
            <LogoMark className="h-6" />
            <span className="text-sm font-semibold tracking-wide">Same Day EMB</span>
            <span className="sr-only">back office home</span>
          </Link>
          <nav aria-label="Back office sections" className="flex-1 overflow-y-auto">
            <NavList items={items} active={active} />
          </nav>
          {user ? <SignedIn user={user} /> : null}
        </div>
      </aside>

      {/* Narrow screens: a bar with a menu that opens over the page, above the floating sound button (z-40). */}
      <div className="sticky top-0 z-[45] border-b border-line bg-ink/95 backdrop-blur print:hidden lg:hidden">
        <MobileMenu
          summary={
            <>
              <span className="flex items-center gap-2.5">
                <LogoMark className="h-6" />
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
            {user ? <SignedIn user={user} /> : null}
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
