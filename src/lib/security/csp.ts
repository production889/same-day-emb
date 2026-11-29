/**
 * Content Security Policy builder.
 *
 * Pure and dependency-free so it can be unit tested and reused by the proxy.
 * The policy is nonce-based: no 'unsafe-inline' for scripts or styles. One
 * consequence is that React `style={{}}` attributes are blocked — use classes.
 */

export interface CspOptions {
  /** Per-request random nonce (base64). */
  nonce: string;
  /** Development needs 'unsafe-eval' for React's debugging tooling. */
  isDevelopment: boolean;
  /** Adds upgrade-insecure-requests. On in production unless explicitly disabled. */
  upgradeInsecureRequests: boolean;
}

const NONCE_PATTERN = /^[A-Za-z0-9+/=_-]{16,}$/;

export function buildContentSecurityPolicy(options: CspOptions): string {
  const { nonce, isDevelopment, upgradeInsecureRequests } = options;

  if (!NONCE_PATTERN.test(nonce)) {
    throw new Error("CSP nonce is missing or malformed");
  }

  const directives: Array<[string, string[]]> = [
    ["default-src", ["'self'"]],
    [
      "script-src",
      [
        "'self'",
        `'nonce-${nonce}'`,
        "'strict-dynamic'",
        ...(isDevelopment ? ["'unsafe-eval'"] : []),
      ],
    ],
    ["style-src", ["'self'", `'nonce-${nonce}'`]],
    // blob: is needed only for local, in-browser artwork previews later on.
    ["img-src", ["'self'", "blob:", "data:"]],
    ["font-src", ["'self'"]],
    ["connect-src", ["'self'"]],
    ["object-src", ["'none'"]],
    ["base-uri", ["'self'"]],
    ["form-action", ["'self'"]],
    ["frame-ancestors", ["'none'"]],
    ["frame-src", ["'none'"]],
    ["manifest-src", ["'self'"]],
    ["worker-src", ["'self'"]],
  ];

  const parts = directives.map(([name, values]) => `${name} ${values.join(" ")}`);
  if (upgradeInsecureRequests) parts.push("upgrade-insecure-requests");

  return parts.join("; ");
}

/** 128 bits of randomness, base64 encoded. */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
