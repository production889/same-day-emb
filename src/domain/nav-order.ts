/**
 * Each person's own order for the back office sidebar. Only the order is theirs: which items they see,
 * their badges and where they lead still come from their role, every time the sidebar is drawn.
 *
 * A saved order is a list of section names. Sections the person no longer has are skipped, and sections
 * added since they saved go back to their default place: right after the item that comes before them in
 * the default order, or first when nothing does.
 */

/** Longest saved order accepted. The sidebar has far fewer items; this only bounds what is stored. */
export const MAX_SAVED_SECTIONS = 50;

/** Keeps only known, unrepeated section names, in the order given. Anything else is dropped. */
export function cleanOrder(saved: unknown, known: readonly string[]): string[] {
  if (!Array.isArray(saved)) return [];
  const allowed = new Set(known);
  const seen = new Set<string>();
  const order: string[] = [];
  for (const section of saved.slice(0, MAX_SAVED_SECTIONS)) {
    if (typeof section !== "string" || !allowed.has(section) || seen.has(section)) continue;
    seen.add(section);
    order.push(section);
  }
  return order;
}

/**
 * The items in the person's order. `items` is the default order for their role; `saved` is what they
 * stored, or null. The result always holds exactly the items given, none added or lost.
 */
export function applyOrder<T extends { section: string }>(items: readonly T[], saved: readonly string[] | null): T[] {
  if (saved === null || saved.length === 0) return [...items];
  const order = cleanOrder(saved, items.map((item) => item.section));
  const bySection = new Map(items.map((item) => [item.section, item]));
  const result: T[] = order.map((section) => bySection.get(section)!);
  const placed = new Set(order);
  items.forEach((item, index) => {
    if (placed.has(item.section)) return;
    // A new item: after the nearest item before it in the default order, or first.
    let at = 0;
    for (let before = index - 1; before >= 0; before--) {
      const found = result.findIndex((other) => other.section === items[before]!.section);
      if (found !== -1) {
        at = found + 1;
        break;
      }
    }
    result.splice(at, 0, item);
    placed.add(item.section);
  });
  return result;
}

/** The order with one section moved a place up (-1) or down (+1). Unchanged at either end or when the section is missing. */
export function moveSection(order: readonly string[], section: string, by: -1 | 1): string[] {
  const from = order.indexOf(section);
  const to = from + by;
  if (from === -1 || to < 0 || to >= order.length) return [...order];
  const moved = [...order];
  [moved[from], moved[to]] = [moved[to]!, moved[from]!];
  return moved;
}

/** Whether an order is the same as the default one, so nothing needs storing. */
export function isDefaultOrder(order: readonly string[], defaults: readonly string[]): boolean {
  return order.length === defaults.length && order.every((section, index) => section === defaults[index]);
}
