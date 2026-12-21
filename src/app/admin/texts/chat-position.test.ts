import { describe, expect, it } from "vitest";

import { shouldStickToNewest } from "./chat-position";

describe("conversation box on a phone", () => {
  it("keeps following new texts while the newest one is in view", () => {
    expect(shouldStickToNewest({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 })).toBe(true);
    expect(shouldStickToNewest({ scrollTop: 560, scrollHeight: 1000, clientHeight: 400 })).toBe(true);
    // A short chat that doesn't scroll at all.
    expect(shouldStickToNewest({ scrollTop: 0, scrollHeight: 300, clientHeight: 400 })).toBe(true);
  });

  it("stays put when someone has scrolled up to read older texts", () => {
    expect(shouldStickToNewest({ scrollTop: 200, scrollHeight: 1000, clientHeight: 400 })).toBe(false);
  });
});
