import { NextResponse, type NextRequest } from "next/server";

import { buildContentSecurityPolicy, generateNonce } from "@/lib/security/csp";

/**
 * Sets a per-request, nonce-based Content Security Policy.
 *
 * This file is NOT an authorization layer. When protected routes exist, every
 * Server Action, route handler and data-access function must check the session
 * and permissions itself (see docs/SECURITY.md, "Authorization").
 */
export function proxy(request: NextRequest) {
  const nonce = generateNonce();
  const isDevelopment = process.env.NODE_ENV === "development";

  const csp = buildContentSecurityPolicy({
    nonce,
    isDevelopment,
    upgradeInsecureRequests:
      !isDevelopment && process.env.ALLOW_INSECURE_LOCAL_PREVIEW !== "true",
  });

  // Next.js reads the nonce from the request's CSP header while rendering.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|icon.svg).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
