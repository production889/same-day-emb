import { describe, expect, it } from "vitest";

import { buildContentSecurityPolicy, generateNonce } from "./csp";

const nonce = "dGVzdC1ub25jZS0xMjM0NTY=";

describe("buildContentSecurityPolicy", () => {
  const production = buildContentSecurityPolicy({
    nonce,
    isDevelopment: false,
    upgradeInsecureRequests: true,
  });

  it("never allows inline or eval'd script in production", () => {
    expect(production).not.toContain("'unsafe-inline'");
    expect(production).not.toContain("'unsafe-eval'");
  });

  it("binds scripts and styles to the request nonce", () => {
    expect(production).toContain(`script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`);
    expect(production).toContain(`style-src 'self' 'nonce-${nonce}'`);
  });

  it("locks down framing, plugins, base URI and form targets", () => {
    expect(production).toContain("frame-ancestors 'none'");
    expect(production).toContain("object-src 'none'");
    expect(production).toContain("base-uri 'self'");
    expect(production).toContain("form-action 'self'");
    expect(production).toContain("default-src 'self'");
  });

  it("allows no third-party origins at all", () => {
    expect(production).not.toMatch(/https?:\/\//);
    expect(production).not.toContain("*");
  });

  it("only relaxes eval in development", () => {
    const development = buildContentSecurityPolicy({
      nonce,
      isDevelopment: true,
      upgradeInsecureRequests: false,
    });
    expect(development).toContain("'unsafe-eval'");
    expect(development).not.toContain("upgrade-insecure-requests");
    expect(production).toContain("upgrade-insecure-requests");
  });

  it("rejects a missing or injected nonce", () => {
    for (const bad of ["", "short", "abc'; script-src *; x='aaaaaaaaaaaa"]) {
      expect(() =>
        buildContentSecurityPolicy({ nonce: bad, isDevelopment: false, upgradeInsecureRequests: true }),
      ).toThrow();
    }
  });
});

describe("generateNonce", () => {
  it("produces unique, well-formed values", () => {
    const values = new Set(Array.from({ length: 200 }, generateNonce));
    expect(values.size).toBe(200);
    for (const value of values) expect(value).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  });
});
