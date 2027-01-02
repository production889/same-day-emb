import "server-only";

import { BadgeDollarSign, Boxes, Compass, Factory, FileText, Inbox, LayoutDashboard, MessageCircle, MessageSquare, MessagesSquare, PenTool, Receipt, Shirt, Tags, UserCog, Users, Video } from "lucide-react";

import { applyOrder } from "@/domain/nav-order";
import { isLeadershipRole } from "@/domain/staff";
import type { CurrentUser } from "@/server/auth";
import { countDigitizing } from "@/server/digitizing-db";
import { countQuotesByStatus } from "@/server/db";
import { savedNavOrder } from "@/server/nav-preferences";
import { countUnansweredTexts } from "@/server/sms-db";
import { listThreads } from "@/server/team-messages";
import { personKey, taggedConversations } from "@/server/team-notes";

/** Which sidebar item a page belongs to. */
export type AdminSection = "today" | "floor" | "digitizing" | "marketing" | "quotes" | "inbox" | "messages" | "invoices" | "customers" | "texts" | "blanks" | "inventory" | "pricing" | "spend" | "staff" | "review" | "eos";

export interface NavItem {
  section: AdminSection;
  href: string;
  label: string;
  icon: typeof FileText;
  /** A number shown beside the label, or null, and what it counts for screen readers. */
  count: number | null;
  countLabel?: string;
}

const MARKETING: NavItem = { section: "marketing", href: "/admin/marketing", label: "Marketing", icon: Video, count: null };

/**
 * The sidebar's items for this person, in the default order. Production staff only answer conversations they
 * are tagged in; digitizers only see digitizing, and marketing only marketing. Without `counts` no badge is
 * looked up (every count is null): for code that only needs to know which items the person has.
 */
export async function defaultNavItems(user: CurrentUser, { counts = true }: { counts?: boolean } = {}): Promise<NavItem[]> {
  if (user.role === "digitizer") {
    return [{ section: "digitizing", href: "/admin/digitizing", label: "Digitizing", icon: PenTool, count: counts ? await countDigitizing(user) : null, countLabel: "to do" }];
  }
  if (user.role === "marketing") return [MARKETING];
  const [waiting, unreadThreads] = counts
    ? await Promise.all([
        taggedConversations(personKey(user)).then((rows) => rows.length),
        listThreads(personKey(user)).then((rows) => rows.filter((row) => row.unread > 0).length),
      ])
    : ([null, null] as const);
  const messages: NavItem = { section: "messages", href: "/admin/messages", label: "Messages", icon: MessageCircle, count: unreadThreads, countLabel: "with new messages" };
  if (user.role === "production") {
    return [
      { section: "inbox", href: "/admin/inbox", label: "For you", icon: Inbox, count: waiting, countLabel: "conversations waiting" },
      messages,
      { section: "floor", href: "/admin/floor", label: "Production floor", icon: Factory, count: null },
    ];
  }
  const [quoteCounts, unanswered, digitizing] = counts ? await Promise.all([countQuotesByStatus(), countUnansweredTexts(), countDigitizing(user)]) : ([null, null, null] as const);
  const items: NavItem[] = [
    ...(isLeadershipRole(user.role) ? [{ section: "eos", href: "/admin/eos", label: "The Big Picture", icon: Compass, count: null } satisfies NavItem] : []),
    { section: "today", href: "/admin/today", label: "Today", icon: LayoutDashboard, count: null },
    { section: "quotes", href: "/admin", label: "Quotes", icon: FileText, count: quoteCounts ? quoteCounts["awaiting-approval"] : null, countLabel: "awaiting approval" },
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

/** The person's items in their own order, and the same items in the default order. */
export async function orderedNavItems(user: CurrentUser, options: { counts?: boolean } = {}): Promise<{ items: NavItem[]; defaults: NavItem[] }> {
  const [defaults, saved] = await Promise.all([defaultNavItems(user, options), savedNavOrder(user)]);
  return { items: applyOrder(defaults, saved), defaults };
}
