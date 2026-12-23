import { describe, expect, it } from "vitest";

import { makeDst, sampleDst } from "../../scripts/functional/sample-dst.mjs";
import { describeDesign, designSvg, readDst, sizeWarning } from "./dst";

describe("readDst", () => {
  it("counts stitches and colors and measures the design", () => {
    const design = readDst(sampleDst(5, 3));
    expect(design).toMatchObject({ stitches: 21, colors: 2, widthMm: 50, heightMm: 30 });
  });
  it("follows every size of move, both ways", () => {
    for (const [dx, dy] of [[1, -1], [-2, 2], [5, -13], [40, 41], [-121, 121], [121, -121], [-77, 64]] as const) {
      const design = readDst(makeDst([[dx, dy, "stitch"]]));
      expect(design?.runs[0]?.points).toEqual([[0, 0], [dx, dy]]);
    }
  });
  it("leaves jumps out of the count, the size and the drawing", () => {
    const design = readDst(makeDst([[100, 100, "jump"], [10, 0, "stitch"], [-50, -50, "jump"], [0, 10, "stitch"]]));
    expect(design?.stitches).toBe(2);
    expect(design?.runs).toHaveLength(2);
    expect(design?.bounds).toEqual({ minX: 60, minY: 50, maxX: 110, maxY: 100 });
  });
  it("counts only colors that stitch something", () => {
    expect(readDst(makeDst([[0, 0, "color"], [10, 0, "stitch"], [0, 0, "color"], [0, 0, "color"], [0, 10, "stitch"], [0, 0, "color"]]))?.colors).toBe(2);
  });
  it("refuses what isn't a DST, or has no stitches", () => {
    expect(readDst(new Uint8Array())).toBeNull();
    expect(readDst(new Uint8Array([0x4c, 0x41, 0x3a, 0x20]))).toBeNull();
    expect(readDst(new Uint8Array(2000).fill(65))).toBeNull();
    expect(readDst(makeDst([]))).toBeNull();
    expect(readDst(makeDst([[10, 10, "jump"]]))).toBeNull();
    const damaged = sampleDst();
    damaged[512 + 5] = 0;
    expect(readDst(damaged)).toBeNull();
  });
});

describe("designSvg", () => {
  it("draws one path per color, the right way up, from numbers only", () => {
    const svg = designSvg(readDst(makeDst([[0, 100, "stitch"], [0, 0, "color"], [50, 0, "stitch"]], '"><script>'))!);
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg).toContain('d="M20 120L20 20"');
    expect(svg).not.toContain("script");
    expect(svg).not.toContain("style=");
  });
});

describe("describing a design", () => {
  const design = { stitches: 8412, colors: 1, widthMm: 88.9, heightMm: 50.8 };
  it("reads in inches", () => {
    expect(describeDesign(design)).toBe("8,412 stitches · 1 color · 3.50 × 2.00 in");
  });
  it("points out a size that's off, and only the side that was asked for", () => {
    expect(sizeWarning(design, { widthIn: 3.5, heightIn: null })).toBeNull();
    expect(sizeWarning(design, { widthIn: 3.45, heightIn: 2 })).toBeNull();
    expect(sizeWarning(design, { widthIn: 4, heightIn: null })).toBe("The design is 3.50 in wide, asked for 4 in.");
    expect(sizeWarning(design, { widthIn: 4, heightIn: 3 })).toContain(", and 2.00 in tall, asked for 3 in.");
  });
});
