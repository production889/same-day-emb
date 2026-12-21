import { describe, expect, it } from "vitest";

import { parseQuoteRequest } from "./quote-request";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}

const complete = {
  firstName: " Ana ",
  lastName: "Lopez",
  email: "Ana@Example.com",
  phone: "(909) 555-0100",
  business: "Lopez Landscaping",
  details: "24 polos with our logo on the left chest.",
  service: "embroidery",
  quantity: "24",
  providingItems: "no",
};

describe("parseQuoteRequest", () => {
  it("turns a complete form into a request", () => {
    const result = parseQuoteRequest(form(complete));
    expect(result).toEqual({
      ok: true,
      request: {
        name: "Ana Lopez",
        email: "ana@example.com",
        phone: "(909) 555-0100",
        business: "Lopez Landscaping",
        details: "24 polos with our logo on the left chest.",
        service: { value: "embroidery", label: "Embroidery", decorationMethod: "embroidery" },
        quantity: 24,
        garmentSource: "we-supply",
      },
    });
  });

  it("leaves the optional questions empty when they are skipped", () => {
    const result = parseQuoteRequest(form({ ...complete, service: "", quantity: "", providingItems: "" }));
    expect(result.ok && result.request).toMatchObject({ service: null, quantity: null, garmentSource: null });
  });

  it("records that the customer brings their own items", () => {
    const result = parseQuoteRequest(form({ ...complete, providingItems: "yes", service: "dtf-gang-sheets" }));
    expect(result.ok && result.request).toMatchObject({ garmentSource: "customer-supplied", service: { decorationMethod: "dtf" } });
  });

  it("names each field that needs fixing", () => {
    const result = parseQuoteRequest(form({ ...complete, firstName: "  ", email: "not-an-email", phone: "123", business: "", quantity: "two dozen", service: "screen-printing" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.errors).sort()).toEqual(["business", "email", "firstName", "phone", "quantity", "service"]);
  });

  it("refuses a form with no fields", () => {
    const result = parseQuoteRequest(new FormData());
    expect(result.ok).toBe(false);
  });
});
