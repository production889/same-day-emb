import type { AdminSection, NavItem } from "../nav-items";

export interface NavGroup {
  /** Unique within one sidebar; a group can appear more than once when the person's order splits it. */
  key: string;
  /** Which of the groups below this is. */
  group: string;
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
 * Puts the person's items under group headings without changing their order. The items are walked in the
 * person's own order (from Arrange menu); a new heading starts whenever an item belongs to a different group
 * than the one before it. With the default order each group appears once; if the person moves a section out
 * of its group, it gets its own heading where they put it, and a group can then appear more than once.
 * Nothing is added or removed: the items are exactly the ones given, in the order given.
 */
export function groupNavItems(items: readonly NavItem[]): NavGroup[] {
  const groups: NavGroup[] = [];
  for (const item of items) {
    const key = groupOf(item.section);
    const last = groups.at(-1);
    if (last !== undefined && last.group === key) {
      last.items.push(item);
    } else {
      const title = GROUPS.find((group) => group.key === key)?.title ?? null;
      groups.push({ key: `${key}-${groups.length}`, group: key, title, items: [item] });
    }
  }
  return groups;
}
