/** A customer's billing address. US addresses; every part is optional until the customer gives it. */
export interface Address {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  postalCode: string | null;
}

export const EMPTY_ADDRESS: Address = { line1: null, line2: null, city: null, state: null, postalCode: null };

export const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota",
  MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon",
  PA: "Pennsylvania", PR: "Puerto Rico", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas",
  UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

const clean = (value: unknown, max: number): string | null => {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
  return text === "" ? null : text;
};

/**
 * Reads an address typed on a form. Returns "bad-state" or "bad-zip" when those parts don't look right;
 * the rest is kept as typed.
 */
export function readAddress(fields: { line1?: unknown; line2?: unknown; city?: unknown; state?: unknown; postalCode?: unknown }): Address | "bad-state" | "bad-zip" {
  const stateText = clean(fields.state, 30);
  let state: string | null = null;
  if (stateText !== null) {
    const upper = stateText.toUpperCase();
    const byName = Object.entries(US_STATES).find(([, name]) => name.toUpperCase() === upper)?.[0];
    state = US_STATES[upper] ? upper : (byName ?? null);
    if (state === null) return "bad-state";
  }
  const zip = clean(fields.postalCode, 12);
  if (zip !== null && !/^\d{5}(-\d{4})?$/.test(zip)) return "bad-zip";
  return { line1: clean(fields.line1, 120), line2: clean(fields.line2, 120), city: clean(fields.city, 80), state, postalCode: zip };
}

export const hasAddress = (address: Address): boolean => Object.values(address).some((part) => part !== null);

/** The address as lines for a label: "123 Main St", "Suite 4", "San Bernardino, CA 92408". */
export function addressLines(address: Address): string[] {
  const place = [address.city, [address.state, address.postalCode].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [address.line1, address.line2, place].filter((line): line is string => Boolean(line));
}
