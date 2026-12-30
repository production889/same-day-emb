import { describe, expect, it } from "vitest";

import { DEFAULT_LIBRARY_VIEW, designName, designStem, extensionOf, isLibraryFiltered, libraryView } from "./design-library";

describe("libraryView", () => {
  it("reads the address, and anything unknown as the default", () => {
    expect(libraryView({})).toEqual(DEFAULT_LIBRARY_VIEW);
    expect(libraryView({ sort: "a-z", stitches: "5k-10k", size: "small" })).toEqual({ sort: "a-z", stitches: "5k-10k", size: "small" });
    expect(libraryView({ sort: "biggest", stitches: "lots", size: "huge" })).toEqual(DEFAULT_LIBRARY_VIEW);
  });

  it("says when the view isn't the default", () => {
    expect(isLibraryFiltered(DEFAULT_LIBRARY_VIEW)).toBe(false);
    expect(isLibraryFiltered({ ...DEFAULT_LIBRARY_VIEW, size: "large" })).toBe(true);
  });
});

describe("design names", () => {
  it("drops the extension and the spaces around the name", () => {
    expect(designName("CONFIRE 4 inch wide .EMB")).toBe("CONFIRE 4 inch wide");
    expect(designStem("CONFIRE 4 inch wide .DST")).toBe("confire 4 inch wide");
    expect(designStem("J. auilar.EMB")).toBe("j. auilar");
    expect(designName("no extension")).toBe("no extension");
  });

  it("keeps the extension as written", () => {
    expect(extensionOf("Abigail.DST")).toBe(".DST");
    expect(extensionOf("J. auilar.emb")).toBe(".emb");
    expect(extensionOf("plain")).toBe("");
  });
});
