import { describe, expect, it } from "vitest";

import { cleanGroupName, cleanMessage, directKey, threadId, threadTitle, titleWithCount, MAX_MESSAGE } from "./team-messages";

describe("directKey", () => {
  it("is the same whoever starts the one-on-one", () => {
    expect(directKey("owner", "a1")).toBe(directKey("a1", "owner"));
    expect(directKey("b2", "a1")).toBe("a1|b2");
  });
});

describe("threadTitle", () => {
  it("names the whole shop, a named group, and the other people otherwise", () => {
    expect(threadTitle({ kind: "shop", name: null, others: [] })).toBe("Whole shop");
    expect(threadTitle({ kind: "group", name: "Saturday rush", others: ["Ana", "Ben"] })).toBe("Saturday rush");
    expect(threadTitle({ kind: "direct", name: null, others: ["Ana"] })).toBe("Ana");
    expect(threadTitle({ kind: "group", name: null, others: ["Ana", "Ben", "Cy", "Dee", "Ed"] })).toBe("Ana, Ben, Cy and 2 more");
  });
});

describe("cleanMessage", () => {
  it("trims, drops carriage returns and caps the length", () => {
    expect(cleanMessage("  hi\r\nthere \n")).toBe("hi\nthere");
    expect(cleanMessage("   ")).toBe("");
    expect(cleanMessage("x".repeat(MAX_MESSAGE + 50))).toHaveLength(MAX_MESSAGE);
  });
});

describe("cleanGroupName", () => {
  it("is null when left empty", () => {
    expect(cleanGroupName("  ")).toBeNull();
    expect(cleanGroupName(" Saturday   rush ")).toBe("Saturday rush");
  });
});

describe("threadId", () => {
  it("only takes a number", () => {
    expect(threadId("42")).toBe("42");
    for (const bad of [undefined, null, "", "4a", "-1", "1 OR 1=1", "9".repeat(16)]) expect(threadId(bad)).toBeNull();
  });
});

describe("titleWithCount", () => {
  it("puts the count in front once, and takes it off at zero", () => {
    expect(titleWithCount("Messages", 2)).toBe("(2) Messages");
    expect(titleWithCount("(2) Messages", 3)).toBe("(3) Messages");
    expect(titleWithCount("(3) Messages", 0)).toBe("Messages");
  });
});
