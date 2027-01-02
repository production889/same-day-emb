import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { StripeInvoiceError, attachStripePayment, findStripePaymentRecord, isStripePaymentAttached, maskedStripeReason, reportStripePayment } = await import("./stripe-invoices");

describe("Stripe refusals in the log", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("masks emails and long numbers in Stripe's message", () => {
    expect(maskedStripeReason("Customer jo@example.com on in_1234567 cannot take 50000")).toBe("Customer [email] on in_[number] cannot take [number]");
    expect(maskedStripeReason("x".repeat(300))).toHaveLength(200);
  });

  it("names the field, or gives the masked reason when Stripe sends neither code nor field", () => {
    expect(new StripeInvoiceError(400, null, "outcome").message).toBe("Stripe request failed with status 400 on outcome");
    expect(new StripeInvoiceError(400, "resource_missing").message).toBe("Stripe request failed with status 400 (resource_missing)");
  });

  it("says which part-payment call Stripe refused, and why", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "The customer field on the invoice must match the customer field on the payment." } }), { status: 400 })),
    );
    await expect(attachStripePayment("in_test_1", "pr_test_1", "11111111-1111-4111-8111-111111111111")).rejects.toThrow(
      "attach_payment: Stripe request failed with status 400: The customer field on the invoice must match the customer field on the payment.",
    );
  });

  it("reports a payment for the invoice's customer", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () => new Response(JSON.stringify({ id: "pr_test_9" })));
    vi.stubGlobal("fetch", fetch);
    await expect(reportStripePayment("cus_test_4", 50000, "Cash", "22222222-2222-4222-8222-222222222222")).resolves.toBe("pr_test_9");
    const [url, init] = fetch.mock.calls[0] ?? ["", {}];
    const body = new URLSearchParams(String(init.body));
    expect(url).toMatch(/\/v1\/payment_records\/report_payment$/);
    expect(body.get("customer_details[customer]")).toBe("cus_test_4");
    expect(body.get("amount_requested[value]")).toBe("50000");
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("sde-payment-record-22222222-2222-4222-8222-222222222222");
    await expect(reportStripePayment("not-a-customer", 50000, "Cash", "k")).rejects.toThrow("Invalid Stripe customer id");
  });

  it("finds a payment record already on the invoice, and ignores a canceled one", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
    const answers = [{ data: [{ status: "paid" }] }, { data: [{ status: "canceled" }] }, { data: [] }];
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response(JSON.stringify(answers.shift())));
    vi.stubGlobal("fetch", fetch);
    expect(await isStripePaymentAttached("in_test_1", "pr_test_1")).toBe(true);
    expect(await isStripePaymentAttached("in_test_1", "pr_test_1")).toBe(false);
    expect(await isStripePaymentAttached("in_test_1", "pr_test_1")).toBe(false);
    expect(fetch.mock.calls[0]?.[0]).toContain("payment%5Bpayment_record%5D=pr_test_1");
  });

  it("finds a record whose report answer was lost, by its payment key, across pages", async () => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_unit");
    const pages = [
      { data: [{ id: "pr_a", metadata: { sde_payment: "other" } }], has_more: true },
      { data: [{ id: "pr_b", metadata: {} }, { id: "pr_c", metadata: { sde_payment: "the-key" } }], has_more: false },
    ];
    const fetch = vi.fn<(url: string) => Promise<Response>>(async () => new Response(JSON.stringify(pages.shift())));
    vi.stubGlobal("fetch", fetch);
    expect(await findStripePaymentRecord("the-key", 1700000000)).toBe("pr_c");
    expect(fetch.mock.calls[0]?.[0]).toContain("created_after=1700000000");
    expect(fetch.mock.calls[1]?.[0]).toContain("starting_after=pr_a");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [], has_more: false }))));
    expect(await findStripePaymentRecord("the-key", 1700000000)).toBeNull();
  });
});
