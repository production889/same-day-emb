import { describe, expect, it } from "vitest";

import type { InvoiceItem } from "./invoice";
import { orderSummary, paymentReminderText } from "./payment-reminder";

const item = (quantity: number, description: string, kind: InvoiceItem["kind"] = "item"): InvoiceItem => ({
  kind,
  description,
  style: null,
  quantity,
  unitCents: 100,
  priceSource: "staff",
  fromEmail: false,
});

describe("orderSummary", () => {
  it("names one, two, or the first two and a count", () => {
    expect(orderSummary([item(24, "black hats")])).toBe("24 black hats");
    expect(orderSummary([item(24, "black hats"), item(12, "tees")])).toBe("24 black hats and 12 tees");
    expect(orderSummary([item(24, "black hats"), item(12, "tees"), item(3, "hoodies")])).toBe("24 black hats, 12 tees and 1 more item");
    expect(orderSummary([item(24, "black hats"), item(12, "tees"), item(3, "hoodies"), item(2, "bags")])).toBe("24 black hats, 12 tees and 2 more items");
  });

  it("leaves out setup and shipping lines", () => {
    expect(orderSummary([item(1, "Setup", "setup"), item(24, "black hats"), item(1, "Shipping", "shipping")])).toBe("24 black hats");
    expect(orderSummary([])).toBe("your order");
  });
});

describe("paymentReminderText", () => {
  it("names the customer, invoice, amount, items, date and link", () => {
    const text = paymentReminderText({
      firstName: "Maria",
      number: "NYWSPHRS-0002",
      items: [item(80, "black hats")],
      totalCents: 88660,
      neededBy: "Thu, Dec 10",
      payUrl: "https://invoice.stripe.com/i/abc",
    });
    expect(text).toBe(
      "Hi Maria, this is Same Day Embroidery. Friendly reminder that invoice NYWSPHRS-0002 ($886.60) for 80 black hats is still open. It's needed by Thu, Dec 10, so please pay when you can. Pay here: https://invoice.stripe.com/i/abc Thank you!",
    );
  });

  it("works without a name, total or date", () => {
    const text = paymentReminderText({ firstName: null, number: "7", items: [item(12, "tees")], totalCents: null, neededBy: null, payUrl: "https://x.test/p" });
    expect(text).toBe("Hi, this is Same Day Embroidery. Friendly reminder that invoice 7 for 12 tees is still open. Please pay when you can. Pay here: https://x.test/p Thank you!");
  });
});
