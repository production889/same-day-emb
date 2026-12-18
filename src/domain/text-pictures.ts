/** Pictures staff can add to a text. */

export const MAX_TEXT_PICTURES = 5;
/**
 * The browser shrinks each picture to this before it is sent, so five fit in one request (Vercel accepts
 * about 4.5 MB; next.config.ts allows 4 MB) and under Twilio's 5 MB limit for one message.
 */
export const TARGET_PICTURE_BYTES = 700 * 1024;
