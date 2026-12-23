/**
 * Reads a Tajima DST, the file embroidery machines run: how many stitches and colors, how big, and the path
 * of the thread so it can be drawn. A DST is a 512-byte text header, then three bytes per move in steps of
 * 0.1 mm. The numbers come from the moves, not the header, because headers are often wrong.
 *
 * A DST holds no thread colors, only where the machine stops to change them.
 */

const HEADER_BYTES = 512;

/** One run of thread between color changes and jumps: points in 0.1 mm, y pointing up. */
export interface Run {
  /** Which thread, counted from 0. */
  color: number;
  points: Array<[number, number]>;
}

export interface Design {
  stitches: number;
  colors: number;
  widthMm: number;
  heightMm: number;
  runs: Run[];
  /** The stitched area in 0.1 mm. */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const bit = (byte: number, position: number) => (byte >> position) & 1;

/** How far one three-byte record moves the needle. */
function move(a: number, b: number, c: number): [number, number] {
  const x =
    bit(a, 0) - bit(a, 1) + 9 * (bit(a, 2) - bit(a, 3)) + 3 * (bit(b, 0) - bit(b, 1)) + 27 * (bit(b, 2) - bit(b, 3)) + 81 * (bit(c, 2) - bit(c, 3));
  const y =
    bit(a, 7) - bit(a, 6) + 9 * (bit(a, 5) - bit(a, 4)) + 3 * (bit(b, 7) - bit(b, 6)) + 27 * (bit(b, 5) - bit(b, 4)) + 81 * (bit(c, 5) - bit(c, 4));
  return [x, y];
}

/** The design in a DST, or null when the file isn't one or has no stitches. */
export function readDst(bytes: Uint8Array): Design | null {
  if (bytes.length < HEADER_BYTES + 3) return null;
  // Every DST header starts with the label field.
  if (bytes[0] !== 0x4c || bytes[1] !== 0x41 || bytes[2] !== 0x3a) return null;

  let x = 0;
  let y = 0;
  let stitches = 0;
  let color = 0;
  let usedColor = -1;
  let colors = 0;
  let run: Run | null = null;
  const runs: Run[] = [];
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const cover = (px: number, py: number) => {
    bounds.minX = Math.min(bounds.minX, px);
    bounds.maxX = Math.max(bounds.maxX, px);
    bounds.minY = Math.min(bounds.minY, py);
    bounds.maxY = Math.max(bounds.maxY, py);
  };

  for (let index = HEADER_BYTES; index + 2 < bytes.length; index += 3) {
    const [a, b, c] = [bytes[index]!, bytes[index + 1]!, bytes[index + 2]!];
    if ((c & 0xf3) === 0xf3) break;
    // The two lowest bits are set in every real record. Anything else is padding or a damaged file.
    if ((c & 0x03) !== 0x03) return null;
    const [dx, dy] = move(a, b, c);
    const from: [number, number] = [x, y];
    x += dx;
    y += dy;
    if ((c & 0xc0) === 0xc0) {
      color += 1;
      run = null;
    } else if ((c & 0x80) === 0x80) {
      run = null;
    } else {
      stitches += 1;
      if (color !== usedColor) {
        usedColor = color;
        colors += 1;
      }
      if (run === null) {
        run = { color: colors - 1, points: [from] };
        runs.push(run);
        cover(...from);
      }
      run.points.push([x, y]);
      cover(x, y);
    }
  }
  if (stitches === 0) return null;
  return { stitches, colors, widthMm: (bounds.maxX - bounds.minX) / 10, heightMm: (bounds.maxY - bounds.minY) / 10, runs, bounds };
}

/** Easy to tell apart on white. They mark the color changes and are not the real thread colors. */
const PREVIEW_COLORS = ["#1f4e79", "#c0392b", "#1e8449", "#b9770e", "#6c3483", "#0e7c86", "#7b3f00", "#c2185b", "#424949", "#5d6d1e"];
/** Keeps a very dense design's drawing to a sensible size. */
const MAX_POINTS = 40_000;

/** The design as an SVG picture. Built only from numbers, so nothing in the file can end up as markup. */
export function designSvg(design: Design): string {
  const margin = 20;
  const { minX, minY, maxX, maxY } = design.bounds;
  const width = maxX - minX + margin * 2;
  const height = maxY - minY + margin * 2;
  const total = design.runs.reduce((sum, run) => sum + run.points.length, 0);
  const step = Math.max(1, Math.ceil(total / MAX_POINTS));
  const paths = new Map<number, string[]>();
  for (const run of design.runs) {
    const kept = run.points.filter((_, index) => index % step === 0 || index === run.points.length - 1);
    const line = kept.map(([px, py], index) => `${index === 0 ? "M" : "L"}${px - minX + margin} ${maxY - py + margin}`).join("");
    paths.set(run.color, [...(paths.get(run.color) ?? []), line]);
  }
  const body = [...paths].map(([color, lines]) => `<path d="${lines.join("")}" stroke="${PREVIEW_COLORS[color % PREVIEW_COLORS.length]}"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/><g fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
}

const inches = (mm: number) => (mm / 25.4).toFixed(2);

/** "8,412 stitches · 3 colors · 3.50 × 2.10 in" */
export function describeDesign(facts: { stitches: number; colors: number; widthMm: number; heightMm: number }): string {
  return `${facts.stitches.toLocaleString("en-US")} ${facts.stitches === 1 ? "stitch" : "stitches"} · ${facts.colors} ${facts.colors === 1 ? "color" : "colors"} · ${inches(facts.widthMm)} × ${inches(facts.heightMm)} in`;
}

/** How much a finished size may differ from what was asked before the page points it out. */
const SIZE_TOLERANCE_IN = 0.1;

/** What's off about the size, or null when it matches what was asked for. */
export function sizeWarning(design: { widthMm: number; heightMm: number }, asked: { widthIn: number | null; heightIn: number | null }): string | null {
  const off = (mm: number, wanted: number | null) => wanted !== null && Math.abs(mm / 25.4 - wanted) > SIZE_TOLERANCE_IN;
  const parts = [
    ...(off(design.widthMm, asked.widthIn) ? [`${inches(design.widthMm)} in wide, asked for ${asked.widthIn} in`] : []),
    ...(off(design.heightMm, asked.heightIn) ? [`${inches(design.heightMm)} in tall, asked for ${asked.heightIn} in`] : []),
  ];
  return parts.length === 0 ? null : `The design is ${parts.join(", and ")}.`;
}
