import { describe, expect, it } from "vitest";

import { matchContacts, type TextContact } from "./text-contacts";

const contacts: TextContact[] = [
  { phone: "+19095550111", name: "Riley Park", company: "Park Landscaping", optedOut: false },
  { phone: "+13235550122", name: "Dana Whitfield", company: null, optedOut: false },
  { phone: "+16265550133", name: null, company: "Whitfield Bakery", optedOut: true },
];
const phones = (typed: string, limit?: number) => matchContacts(contacts, typed, limit).map((contact) => contact.phone);

describe("matchContacts", () => {
  it("finds customers by any part of their name or company, in any case", () => {
    expect(phones("whitfield")).toEqual(["+13235550122", "+16265550133"]);
    expect(phones("landscaping riley")).toEqual(["+19095550111"]);
  });
  it("finds customers by part of their number, however it is typed", () => {
    expect(phones("(323) 555")).toEqual(["+13235550122"]);
  });
  it("suggests nobody before anything useful is typed", () => {
    expect(phones("  ")).toEqual([]);
    expect(phones("5")).toEqual([]);
    expect(phones("zzz")).toEqual([]);
  });
  it("keeps the list short", () => {
    expect(phones("whitfield", 1)).toEqual(["+13235550122"]);
  });
});
