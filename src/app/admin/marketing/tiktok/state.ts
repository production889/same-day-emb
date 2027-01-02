export const PAGE = "/admin/marketing/tiktok";

/** A random value kept in the owner's browser while they are on TikTok. TikTok sends it back, and the two must match. */
export const STATE_COOKIE = "sde_tiktok_state";

/** `lax`, because coming back from TikTok starts on another site. */
export const stateCookie = (maxAge: number) => ({ httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: PAGE, maxAge });
