import { describe, expect, it } from "vitest";

import { DEFAULT_BACK_OFFICE_VIEW, otherView, parseBackOfficeView } from "./back-office-view";

describe("parseBackOfficeView", () => {
  it("reads the known views", () => {
    expect(parseBackOfficeView("standard")).toBe("standard");
    expect(parseBackOfficeView("deco")).toBe("deco");
  });

  it("falls back to the current view for anything else", () => {
    expect(DEFAULT_BACK_OFFICE_VIEW).toBe("standard");
    for (const value of [undefined, null, "", "Deco", " deco", 1, {}, ["deco"]]) expect(parseBackOfficeView(value)).toBe("standard");
  });
});

describe("otherView", () => {
  it("offers the view not in use", () => {
    expect(otherView("standard")).toBe("deco");
    expect(otherView("deco")).toBe("standard");
  });
});
