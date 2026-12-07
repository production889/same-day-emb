import { describe, expect, it } from "vitest";

import { addressLines, hasAddress, readAddress } from "./address";

describe("readAddress", () => {
  it("keeps what was typed, with the state as two letters", () => {
    expect(readAddress({ line1: " 123  Main St ", city: "San Bernardino", state: "california", postalCode: "92408" })).toEqual({
      line1: "123 Main St",
      line2: null,
      city: "San Bernardino",
      state: "CA",
      postalCode: "92408",
    });
    expect(readAddress({ state: "ca" })).toMatchObject({ state: "CA" });
  });
  it("refuses a state or ZIP that doesn't look right", () => {
    expect(readAddress({ state: "Cali" })).toBe("bad-state");
    expect(readAddress({ postalCode: "9240" })).toBe("bad-zip");
    expect(readAddress({ postalCode: "92408-1234" })).toMatchObject({ postalCode: "92408-1234" });
  });
  it("allows an empty address", () => {
    const empty = readAddress({});
    expect(empty !== "bad-state" && empty !== "bad-zip" && hasAddress(empty)).toBe(false);
  });
});

describe("addressLines", () => {
  it("formats for a label", () => {
    expect(addressLines({ line1: "123 Main St", line2: "Suite 4", city: "San Bernardino", state: "CA", postalCode: "92408" })).toEqual(["123 Main St", "Suite 4", "San Bernardino, CA 92408"]);
    expect(addressLines({ line1: null, line2: null, city: "Fontana", state: "CA", postalCode: null })).toEqual(["Fontana, CA"]);
  });
});
