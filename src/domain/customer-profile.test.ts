import { describe, expect, it } from "vitest";

import { gmailSearchUrl, instagramUsername, matchCustomers } from "./customer-profile";

describe("gmailSearchUrl", () => {
  it("searches the shop's mailbox for mail to and from the customer", () => {
    expect(gmailSearchUrl("Riley+hats@Example.com", "sales@shop.test")).toBe(
      "https://mail.google.com/mail/u/?authuser=sales%40shop.test#search/from%3Ariley%2Bhats%40example.com%20OR%20to%3Ariley%2Bhats%40example.com",
    );
  });
  it("gives no link without a plain email address", () => {
    expect(gmailSearchUrl(null, "sales@shop.test")).toBeNull();
    expect(gmailSearchUrl("riley", "sales@shop.test")).toBeNull();
    expect(gmailSearchUrl("a@b.com OR in:anywhere", "sales@shop.test")).toBeNull();
  });
});

describe("instagramUsername", () => {
  it("reads a username however it is pasted", () => {
    expect(instagramUsername("@Riley.Hats")).toBe("riley.hats");
    expect(instagramUsername("https://www.instagram.com/riley.hats/?hl=en")).toBe("riley.hats");
    expect(instagramUsername(" riley_hats ")).toBe("riley_hats");
  });
  it("refuses anything that isn't a username", () => {
    for (const bad of ["", "riley hats", "javascript:alert(1)", "https://example.com/riley", "x".repeat(31)]) expect(instagramUsername(bad)).toBeNull();
  });
});

describe("matchCustomers", () => {
  const riley = { id: "1", name: "Riley Park", company: "Park Landscaping", email: "riley@example.test", phone: null };
  const dana = { id: "2", name: "Dana Lee", company: null, email: null, phone: "+19095550100" };
  it("matches every word against name, company, email and phone", () => {
    expect(matchCustomers([riley, dana], "landscaping RILEY@")).toEqual([riley]);
    expect(matchCustomers([riley, dana], "5550100")).toEqual([dana]);
    expect(matchCustomers([riley, dana], "  ")).toEqual([]);
  });
});
