import type { AdminSection, NavItem } from "../nav-items";

export interface NavGroup {
  key: string;
  /** Null for the items shown above the first heading. */
  title: string | null;
  items: NavItem[];
}

/**
 * The DecoNetwork-style sidebar's groups, after the Business Hub menu (Sales & Service, Processing, Accounts,
 * Products), with Marketing added for the section Same Day OS has and Business Hub does not.
 */
const GROUPS: Array<{ key: string; title: string | null; sections: readonly AdminSection[] }> = [
  { key: "top", title: null, sections: ["eos"] },
  { key: "sales", title: "Sales & Service", sections: ["today", "quotes", "inbox", "invoices", "texts", "messages"] },
  { key: "processing", title: "Processing", sections: ["floor", "digitizing", "blanks"] },
  { key: "accounts", title: "Accounts", sections: ["customers", "staff", "review", "spend"] },
  { key: "products", title: "Products", sections: ["inventory", "pricing"] },
  { key: "marketing", title: "Marketing", sections: ["marketing"] },
];

/** Where a section goes; one no group names (a section added later) goes under the last group rather than disappearing. */
const LAST_GROUP = "marketing";

function groupOf(section: AdminSection): string {
  return GROUPS.find((group) => group.sections.includes(section))?.key ?? LAST_GROUP;
}

/**
 * Puts the person's items into groups. Each group keeps the items in the person's own order (from Arrange
 * menu); empty groups are left out. Nothing is added or removed: the items are exactly the ones given.
 */
export function groupNavItems(items: readonly NavItem[]): NavGroup[] {
  return GROUPS.map((group) => ({ key: group.key, title: group.title, items: items.filter((item) => groupOf(item.section) === group.key) })).filter(
    (group) => group.items.length > 0,
  );
}
