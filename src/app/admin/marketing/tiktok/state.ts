import { createHash } from "node:crypto";

export const PAGE = "/admin/marketing/tiktok";

/**
 * The cookie for one sign-in. It holds a random value that TikTok sends back, and the two must match. Each sign-in
 * has its own, so two tabs don't undo each other. The name is a hash, so it gives nothing away and is always valid.
 */
export const stateCookieName = (state: string) => `sde_tiktok_state_${createHash("sha256").update(state).digest("hex").slice(0, 16)}`;

/** `lax`, because coming back from TikTok starts on another site. */
export const stateCookie = (maxAge: number) => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: PAGE, maxAge });
