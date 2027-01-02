import { FileText } from "lucide-react";
import { describe, expect, it } from "vitest";

import type { AdminSection, NavItem } from "../nav-items";
import { groupNavItems } from "./nav-groups";

const item = (section: AdminSection): NavItem => ({ section, href: `/admin/${section}`, label: section, icon: FileText, count: null });

describe("groupNavItems", () => {
  it("keeps every item exactly once, in the person's order, across groups", () => {
    const items = (["pricing", "customers", "quotes", "today", "floor"] as const).map(item);
    const groups = groupNavItems(items);
    expect(groups.map((group) => group.group)).toEqual(["products", "accounts", "sales", "processing"]);
    expect(groups.flatMap((group) => group.items)).toEqual(items);
  });

  it("shows the default order with each group once", () => {
    const groups = groupNavItems((["eos", "today", "quotes", "invoices", "floor", "digitizing", "customers", "staff", "inventory", "marketing"] as const).map(item));
    expect(groups.map((group) => group.title)).toEqual([null, "Sales & Service", "Processing", "Accounts", "Products", "Marketing"]);
  });

  it("gives a section moved out of its group its own heading where the person put it", () => {
    const groups = groupNavItems((["customers", "today", "quotes", "inventory", "invoices"] as const).map(item));
    expect(groups.map((group) => [group.title, group.items.map((entry) => entry.section)])).toEqual([
      ["Accounts", ["customers"]],
      ["Sales & Service", ["today", "quotes"]],
      ["Products", ["inventory"]],
      ["Sales & Service", ["invoices"]],
    ]);
    expect(new Set(groups.map((group) => group.key)).size).toBe(groups.length);
  });

  it("keeps the person's own order inside a group", () => {
    const groups = groupNavItems((["invoices", "today", "quotes"] as const).map(item));
    expect(groups[0]?.items.map((entry) => entry.section)).toEqual(["invoices", "today", "quotes"]);
  });

  it("shows The Big Picture without a heading", () => {
    const groups = groupNavItems((["today", "eos"] as const).map(item));
    // The Big Picture has no heading even when the person moves it down.
    expect(groups[1]).toMatchObject({ group: "top", title: null });
    expect(groups[1]?.items.map((entry) => entry.section)).toEqual(["eos"]);
  });

  it("gives a single-section role one group", () => {
    expect(groupNavItems([item("marketing")]).map((group) => group.title)).toEqual(["Marketing"]);
    expect(groupNavItems([item("digitizing")]).map((group) => group.title)).toEqual(["Processing"]);
  });
});
