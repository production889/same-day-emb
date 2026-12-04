import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("reading Gmail messages", () => {
  it("splits a From header into name and address", async () => {
    const { parseFrom } = await import("./gmail");
    expect(parseFrom('"Dana Whitfield" <Dana@Example.test>')).toEqual({ name: "Dana Whitfield", email: "dana@example.test" });
    expect(parseFrom("dana@example.test")).toEqual({ name: null, email: "dana@example.test" });
    expect(parseFrom("not an address")).toEqual({ name: null, email: null });
  });

  it("drops the quoted copy of earlier emails from a reply", async () => {
    const { withoutQuotedReply } = await import("./gmail");
    const reply = "Make it 100 instead.\n\nOn Tue, Dec 1, 2026 at 9:00 AM Shop <sales@example.test> wrote:\n> We need 80 black hats.\n> Thanks";
    expect(withoutQuotedReply(reply)).toBe("Make it 100 instead.");
  });
});
