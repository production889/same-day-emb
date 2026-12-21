/** Phones type curly quotes and staff type straight ones. Lower case, with quotes made straight. */
const plain = (value: string) => value.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"');

export interface TextSearch {
  /** Every one of these must be in the customer's details, or in one message. */
  words: string[];
  /** Part of a phone number, when what was typed could be one. */
  digits: string | null;
}

/** What to look for in the Texts tab, from what staff typed. Null when nothing was typed. */
export function readTextSearch(typed: string): TextSearch | null {
  const words = plain(typed).trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const digits = /\p{L}/u.test(typed) ? "" : typed.replace(/\D/g, "");
  return { words, digits: digits.length >= 3 ? digits : null };
}

/** A message cut to start just before the first word found, so the match shows on one line. */
export function matchSnippet(body: string, words: string[]): string {
  const text = plain(body);
  const hits = words.map((word) => text.indexOf(word)).filter((at) => at >= 0);
  const first = hits.length > 0 ? Math.min(...hits) : 0;
  if (first <= 20) return body;
  const space = body.indexOf(" ", first - 20);
  return `…${body.slice(space >= 0 && space < first ? space + 1 : first)}`;
}
