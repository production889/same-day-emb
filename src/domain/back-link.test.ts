import { describe, expect, it } from "vitest";

import { safeBackLink, withParam } from "./back-link";

describe("safeBackLink", () => {
  it("keeps back office pages", () => {
    expect(safeBackLink("/admin/floor?dept=embroidery", "/x")).toBe("/admin/floor?dept=embroidery");
    expect(safeBackLink("/admin/quotes/abc-123#production", "/x")).toBe("/admin/quotes/abc-123#production");
  });
  it("refuses anything else", () => {
    for (const bad of ["//evil.example/admin", "https://evil.example", "/administrator", "/admin/../q", "/", null, 3]) expect(safeBackLink(bad, "/x")).toBe("/x");
  });
});

describe("withParam", () => {
  it("sets one value and keeps the anchor", () => {
    expect(withParam("/admin/floor?dept=dtf", "notice", "started")).toBe("/admin/floor?dept=dtf&notice=started");
    expect(withParam("/admin/quotes/a?notice=old#production", "notice", "new")).toBe("/admin/quotes/a?notice=new#production");
  });
});
