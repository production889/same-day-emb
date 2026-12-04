import { createHmac } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const SECRET = "whsec_unit_test_secret_value";
const sign = (body: string, timestamp: number, secret = SECRET) => `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`;

describe("Stripe webhook signatures", () => {
  beforeEach(() => vi.stubEnv("STRIPE_WEBHOOK_SECRET", SECRET));
  afterEach(() => vi.unstubAllEnvs());

  const body = '{"id":"evt_1","type":"invoice.paid"}';
  const now = 1_800_000_000;

  it("accepts a correctly signed, recent event", async () => {
    const { isValidWebhookSignature } = await import("./stripe-invoices");
    expect(isValidWebhookSignature(body, sign(body, now), now)).toBe(true);
  });

  it("accepts when any one of several v1 signatures matches, and ignores other entries", async () => {
    const { isValidWebhookSignature } = await import("./stripe-invoices");
    expect(isValidWebhookSignature(body, `${sign(body, now, "whsec_an_old_rolled_secret")},v0=abc,payload=xyz,${sign(body, now).split(",")[1]}`, now)).toBe(true);
  });

  it("refuses a changed body, a wrong secret, an old timestamp, and a missing header", async () => {
    const { isValidWebhookSignature } = await import("./stripe-invoices");
    expect(isValidWebhookSignature(`${body} `, sign(body, now), now)).toBe(false);
    expect(isValidWebhookSignature(body, sign(body, now, "whsec_someone_elses_secret"), now)).toBe(false);
    expect(isValidWebhookSignature(body, sign(body, now - 301), now)).toBe(false);
    expect(isValidWebhookSignature(body, null, now)).toBe(false);
    expect(isValidWebhookSignature(body, "v1=abc", now)).toBe(false);
  });

  it("refuses everything when no signing secret is set", async () => {
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "");
    const { isValidWebhookSignature } = await import("./stripe-invoices");
    expect(isValidWebhookSignature(body, sign(body, now, ""), now)).toBe(false);
  });
});
