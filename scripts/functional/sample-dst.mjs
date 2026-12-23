// Makes small, real DST files for tests: a 512-byte header, then three bytes for each move, in 0.1 mm.

/** One move of up to 121 steps each way. kind is "stitch", "jump" or "color". */
function record(dx, dy, kind) {
  const bytes = [0, 0, kind === "color" ? 0xc3 : kind === "jump" ? 0x83 : 0x03];
  const set = (byte, bit) => (bytes[byte] |= 1 << bit);
  // [size, byte, bit for +x, bit for -x, bit for +y, bit for -y]
  const steps = [[81, 2, 2, 3, 5, 4], [27, 1, 2, 3, 5, 4], [9, 0, 2, 3, 5, 4], [3, 1, 0, 1, 7, 6], [1, 0, 0, 1, 7, 6]];
  let [x, y] = [dx, dy];
  for (const [size, byte, plusX, minusX, plusY, minusY] of steps) {
    const reach = (size - 1) / 2;
    if (Math.abs(x) > reach) {
      set(byte, x > 0 ? plusX : minusX);
      x -= Math.sign(x) * size;
    }
    if (Math.abs(y) > reach) {
      set(byte, y > 0 ? plusY : minusY);
      y -= Math.sign(y) * size;
    }
  }
  if (x !== 0 || y !== 0) throw new Error(`A DST move can't be ${dx}, ${dy}`);
  return bytes;
}

/** @param {Array<[number, number, "stitch" | "jump" | "color"]>} moves */
export function makeDst(moves, label = "SAMPLE") {
  const header = Buffer.alloc(512, 0x20);
  header.write(`LA:${label.padEnd(16).slice(0, 16)}\r`, 0, "latin1");
  return Buffer.concat([header, Buffer.from(moves.flatMap((move) => record(...move))), Buffer.from([0, 0, 0xf3])]);
}

/** A rectangle outline in one color, then a line across it in a second. Sides in whole 10 mm steps. */
export function sampleDst(tensWide = 5, tensTall = 3) {
  const side = (count, dx, dy) => Array.from({ length: count }, () => [dx, dy, "stitch"]);
  return makeDst([...side(tensWide, 100, 0), ...side(tensTall, 0, 100), ...side(tensWide, -100, 0), ...side(tensTall, 0, -100), [0, 0, "color"], ...side(tensWide, 100, 0)]);
}
