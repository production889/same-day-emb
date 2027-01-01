/**
 * The design library's words for sorting and filtering, shared by the page and the database. A design is
 * the files with the same name kept on the same customer, quote, invoice or library: an EMB and its DST,
 * say. Sizes are compared by width, the way the shop names them ("4 inch wide").
 */

export const LIBRARY_SORTS = ["newest", "most-stitches", "fewest-stitches", "largest", "smallest", "a-z", "z-a"] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];
export const LIBRARY_SORT_LABELS: Record<LibrarySort, string> = {
  newest: "Newest",
  "most-stitches": "Most stitches",
  "fewest-stitches": "Fewest stitches",
  largest: "Widest",
  smallest: "Narrowest",
  "a-z": "A–Z",
  "z-a": "Z–A",
};

export const STITCH_RANGES = ["any", "under-5k", "5k-10k", "over-10k"] as const;
export type StitchRange = (typeof STITCH_RANGES)[number];
export const STITCH_RANGE_LABELS: Record<StitchRange, string> = { any: "Any", "under-5k": "Under 5,000", "5k-10k": "5,000–10,000", "over-10k": "Over 10,000" };
/** Stitches from (inclusive) and below (exclusive); null for no limit. */
export const STITCH_BOUNDS: Record<StitchRange, [number | null, number | null]> = {
  any: [null, null],
  "under-5k": [null, 5000],
  "5k-10k": [5000, 10001],
  "over-10k": [10001, null],
};

export const SIZE_RANGES = ["any", "small", "medium", "large"] as const;
export type SizeRange = (typeof SIZE_RANGES)[number];
export const SIZE_RANGE_LABELS: Record<SizeRange, string> = { any: "Any", small: "Up to 4.5 in wide", medium: "4.5–8 in wide", large: "Over 8 in wide" };
const MM_PER_INCH = 25.4;
/** Width in mm from (exclusive) up to (inclusive); null for no limit. */
export const SIZE_BOUNDS: Record<SizeRange, [number | null, number | null]> = {
  any: [null, null],
  small: [null, 4.5 * MM_PER_INCH],
  medium: [4.5 * MM_PER_INCH, 8 * MM_PER_INCH],
  large: [8 * MM_PER_INCH, null],
};

export interface LibraryView {
  sort: LibrarySort;
  stitches: StitchRange;
  size: SizeRange;
}

export const DEFAULT_LIBRARY_VIEW: LibraryView = { sort: "newest", stitches: "any", size: "any" };

const pick = <T extends string>(choices: readonly T[], value: string | undefined, fallback: T): T => (choices as readonly string[]).includes(value ?? "") ? (value as T) : fallback;

/** The view the address asks for, with anything unknown read as the default. */
export function libraryView(params: { sort?: string; stitches?: string; size?: string }): LibraryView {
  return {
    sort: pick(LIBRARY_SORTS, params.sort, DEFAULT_LIBRARY_VIEW.sort),
    stitches: pick(STITCH_RANGES, params.stitches, DEFAULT_LIBRARY_VIEW.stitches),
    size: pick(SIZE_RANGES, params.size, DEFAULT_LIBRARY_VIEW.size),
  };
}

/** True when the view isn't the default, so the filter button can say so. */
export const isLibraryFiltered = (view: LibraryView) => view.sort !== "newest" || view.stitches !== "any" || view.size !== "any";

/** A file's name without its extension, trimmed: "CONFIRE 4 inch wide .EMB" is "CONFIRE 4 inch wide". */
export const designName = (fileName: string) => fileName.replace(/\.[^.]*$/, "").trim();

/** The key a design's files share: the name without extension, trimmed, in lower case. */
export const designStem = (fileName: string) => designName(fileName).toLowerCase();

/** The extension with its dot, as written: ".DST". Empty when there is none. */
export const extensionOf = (fileName: string) => fileName.match(/\.[^.]*$/)?.[0] ?? "";
