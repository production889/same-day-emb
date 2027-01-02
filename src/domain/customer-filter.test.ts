import { describe, expect, it } from "vitest";

import { matchesCustomer } from "./customer-filter";

const customer = { name: "Ana Ruiz", company: "Ruiz Plumbing", email: "ana@example.com", phone: "(909) 555-0142" };

describe("matchesCustomer", () => {
  it("matches everything for an empty filter", () => {
    expect(matchesCustomer(customer, "")).toBe(true);
    expect(matchesCustomer(customer, "   ")).toBe(true);
  });

  it("needs every word, in any field, any case", () => {
    expect(matchesCustomer(customer, "ana plumbing")).toBe(true);
    expect(matchesCustomer(customer, "EXAMPLE.com")).toBe(true);
    expect(matchesCustomer(customer, "ana electric")).toBe(false);
  });

  it("finds a phone number however it is written", () => {
    expect(matchesCustomer(customer, "9095550142")).toBe(true);
    expect(matchesCustomer(customer, "555-0142")).toBe(true);
    expect(matchesCustomer(customer, "12")).toBe(false);
  });

  it("copes with missing fields", () => {
    expect(matchesCustomer({ name: null, company: null, email: null, phone: null }, "ana")).toBe(false);
  });
});
