import { describe, expect, it } from "vitest";

import { centredScrollLeft, hiddenEdges } from "./tab-scroll";

describe("status tabs on a narrow screen", () => {
  const row = { clientWidth: 390, scrollWidth: 860 };

  it("centres the selected tab, without scrolling past either end", () => {
    expect(centredScrollLeft(row, { offsetLeft: 400, offsetWidth: 100 })).toBe(255);
    expect(centredScrollLeft(row, { offsetLeft: 20, offsetWidth: 90 })).toBe(0);
    // The last tab (Rejected) ends at the row's end: scroll as far as the row goes.
    expect(centredScrollLeft(row, { offsetLeft: 740, offsetWidth: 110 })).toBe(470);
  });

  it("marks the edges that hide more tabs", () => {
    expect(hiddenEdges({ ...row, scrollLeft: 0 })).toEqual({ start: false, end: true });
    expect(hiddenEdges({ ...row, scrollLeft: 200 })).toEqual({ start: true, end: true });
    expect(hiddenEdges({ ...row, scrollLeft: 470 })).toEqual({ start: true, end: false });
    expect(hiddenEdges({ clientWidth: 1000, scrollWidth: 1000, scrollLeft: 0 })).toEqual({ start: false, end: false });
  });
});
