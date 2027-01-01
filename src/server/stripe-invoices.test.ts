import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { StripeInvoiceError, maskedStripeReason, recordStripePartPayment } = await import("./stripe-invoices");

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
      vi.fn(async () => new Response(JSON.stringify({ error: { type: "invalid_request_error", message: "Partial payments are not enabled for jo@example.com" } }), { status: 400 })),
    );
    await expect(recordStripePartPayment("in_test_1", 5000, "Zelle", "11111111-1111-4111-8111-111111111111")).rejects.toThrow(
      "report_payment: Stripe request failed with status 400: Partial payments are not enabled for [email]",
    );
  });
});
