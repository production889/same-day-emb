import { FileText } from "lucide-react";
import { describe, expect, it } from "vitest";

import type { AdminSection, NavItem } from "../nav-items";
import { groupNavItems } from "./nav-groups";

const item = (section: AdminSection): NavItem => ({ section, href: `/admin/${section}`, label: section, icon: FileText, count: null });

describe("groupNavItems", () => {
  it("keeps every item exactly once and leaves out empty groups", () => {
    const items = (["pricing", "customers", "quotes", "today", "floor"] as const).map(item);
    const groups = groupNavItems(items);
    expect(groups.map((group) => group.key)).toEqual(["sales", "processing", "accounts", "products"]);
    expect(groups.flatMap((group) => group.items).sort((a, b) => a.section.localeCompare(b.section))).toEqual([...items].sort((a, b) => a.section.localeCompare(b.section)));
  });

  it("keeps the person's own order inside a group", () => {
    const groups = groupNavItems((["invoices", "today", "quotes"] as const).map(item));
    expect(groups[0]?.items.map((entry) => entry.section)).toEqual(["invoices", "today", "quotes"]);
  });

  it("puts The Big Picture above the first heading", () => {
    const groups = groupNavItems((["today", "eos"] as const).map(item));
    expect(groups[0]).toMatchObject({ key: "top", title: null });
    expect(groups[0]?.items.map((entry) => entry.section)).toEqual(["eos"]);
  });

  it("gives a single-section role one group", () => {
    expect(groupNavItems([item("marketing")]).map((group) => group.title)).toEqual(["Marketing"]);
    expect(groupNavItems([item("digitizing")]).map((group) => group.title)).toEqual(["Processing"]);
  });
});
