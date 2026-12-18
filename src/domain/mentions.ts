/** Finding who is tagged in an internal note, by "@jenny". */

/** The owner isn't in the staff table, so tags use this in place of a staff id. */
export const OWNER_KEY = "owner";

export interface Taggable {
  /** Staff id, or OWNER_KEY. */
  key: string;
  name: string;
  username: string;
}

export interface Mentions {
  keys: string[];
  /** What was typed after an @ that isn't anyone here. */
  unknown: string[];
}

/** Matches a username, a full name, or a first name only one person has. An @ inside an email address is ignored. */
export function findMentions(body: string, people: Taggable[]): Mentions {
  const handles = new Map<string, string | null>();
  for (const person of people) {
    const name = person.name.toLowerCase();
    for (const handle of new Set([name, name.split(" ")[0] ?? name])) {
      handles.set(handle, handles.has(handle) ? null : person.key);
    }
  }
  for (const person of people) handles.set(person.username.toLowerCase(), person.key);
  const longestFirst = [...handles].sort(([a], [b]) => b.length - a.length);

  const keys = new Set<string>();
  const unknown = new Set<string>();
  const text = body.toLowerCase();
  for (const match of text.matchAll(/(?<![\p{L}\p{N}._%+-])@(?=[\p{L}\p{N}])/gu)) {
    const rest = text.slice(match.index + 1);
    const found = longestFirst.find(([handle]) => rest.startsWith(handle) && !/^[\p{L}\p{N}_]/u.test(rest.slice(handle.length)));
    if (found?.[1]) keys.add(found[1]);
    else unknown.add(/^[\p{L}\p{N}_-]+/u.exec(rest)?.[0] ?? rest.slice(0, 20));
  }
  return { keys: [...keys], unknown: [...unknown] };
}
