import { describe, expect, it } from "vitest";

import { matchSnippet, readTextSearch } from "./text-search";

describe("readTextSearch", () => {
  it("finds nothing to search for in a blank box", () => {
    expect(readTextSearch("   ")).toBeNull();
  });
  it("splits words, ignoring case and curly quotes", () => {
    expect(readTextSearch(" Can’t  PAY ")).toEqual({ words: ["can't", "pay"], digits: null });
  });
  it("reads a phone number in any format", () => {
    expect(readTextSearch("(909) 380-53")?.digits).toBe("90938053");
  });
  it("does not treat short numbers or numbers with words as a phone", () => {
    expect(readTextSearch("50")?.digits).toBeNull();
    expect(readTextSearch("500 hats")?.digits).toBeNull();
  });
});

describe("matchSnippet", () => {
  it("keeps a message whole when the match is near the start", () => {
    expect(matchSnippet("Logo on the right side", ["right"])).toBe("Logo on the right side");
  });
  it("starts a long message just before the match", () => {
    expect(matchSnippet("Size is fine, logo on the right side and name on the navy stocking", ["stocking"])).toBe("…name on the navy stocking");
  });
  it("shows the match when nothing before it has a space", () => {
    expect(matchSnippet(`${"a".repeat(40)}hat`, ["hat"])).toBe("…hat");
  });
});
