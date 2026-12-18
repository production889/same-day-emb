import { describe, expect, it } from "vitest";

import { findMentions } from "./mentions";

const people = [
  { key: "1", name: "Jenny Park", username: "jenny" },
  { key: "2", name: "Maria Lopez", username: "ml" },
  { key: "3", name: "Maria Cruz", username: "maria.c" },
  { key: "owner", name: "Owner", username: "owner" },
];

describe("findMentions", () => {
  it("finds people by username, full name or first name, in any case, once each", () => {
    expect(findMentions("@Jenny can we use this? thanks @jenny.", people).keys).toEqual(["1"]);
    expect(findMentions("(@jenny park) and @Owner", people).keys).toEqual(["1", "owner"]);
    expect(findMentions("ask @maria.c", people).keys).toEqual(["3"]);
    expect(findMentions("ask @Maria Lopez, please", people).keys).toEqual(["2"]);
  });
  it("doesn't guess between two people with the same first name", () => {
    expect(findMentions("@maria?", people)).toEqual({ keys: [], unknown: ["maria"] });
  });
  it("reports names nobody has, and ignores email addresses and a longer word", () => {
    expect(findMentions("@jeny look", people)).toEqual({ keys: [], unknown: ["jeny"] });
    expect(findMentions("@jennyfer", people)).toEqual({ keys: [], unknown: ["jennyfer"] });
    expect(findMentions("mail sam@jenny.com or 5 @ $3", people)).toEqual({ keys: [], unknown: [] });
  });
});
