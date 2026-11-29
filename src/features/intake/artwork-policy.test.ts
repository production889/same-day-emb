import { describe, expect, it } from "vitest";

import {
  ARTWORK_POLICY,
  displayFileName,
  formatBytes,
  isAllowedArtworkType,
  validateArtworkSelection,
} from "./artwork-policy";

const png = { name: "logo.png", size: 120_000, type: "image/png" };

describe("artwork type allowlist", () => {
  it("accepts PNG, JPG and PDF", () => {
    expect(isAllowedArtworkType(png)).toBe(true);
    expect(isAllowedArtworkType({ name: "Logo.JPEG", size: 1, type: "image/jpeg" })).toBe(true);
    expect(isAllowedArtworkType({ name: "proof.pdf", size: 1, type: "application/pdf" })).toBe(true);
  });

  it.each([
    ["logo.svg", "image/svg+xml"],
    ["logo.html", "text/html"],
    ["setup.exe", "application/x-msdownload"],
    ["design.ai", "application/postscript"],
    ["logo", "image/png"],
    ["", ""],
  ])("rejects %s (%s)", (name, type) => {
    expect(isAllowedArtworkType({ name, size: 1, type })).toBe(false);
  });

  it("rejects a mismatch between extension and declared type", () => {
    expect(isAllowedArtworkType({ name: "logo.png", size: 1, type: "image/svg+xml" })).toBe(false);
    expect(isAllowedArtworkType({ name: "payload.svg", size: 1, type: "image/png" })).toBe(false);
    expect(isAllowedArtworkType({ name: "logo.png.exe", size: 1, type: "image/png" })).toBe(false);
  });
});

describe("validateArtworkSelection", () => {
  it("enforces size limits", () => {
    const result = validateArtworkSelection([], [
      { ...png, name: "big.png", size: ARTWORK_POLICY.maxBytesPerFile + 1 },
      { ...png, name: "edge.png", size: ARTWORK_POLICY.maxBytesPerFile },
      { ...png, name: "empty.png", size: 0 },
    ]);
    expect(result.accepted.map((file) => file.name)).toEqual(["edge.png"]);
    expect(result.rejected.map((file) => file.name)).toEqual(["big.png", "empty.png"]);
  });

  it("enforces the file-count limit across existing and new files", () => {
    const existing = [
      { ...png, name: "a.png" },
      { ...png, name: "b.png" },
    ];
    const result = validateArtworkSelection(existing, [
      { ...png, name: "c.png" },
      { ...png, name: "d.png" },
    ]);
    expect(result.accepted.map((file) => file.name)).toEqual(["c.png"]);
    expect(result.rejected[0]?.reason).toContain("Limit is 3 files");
  });

  it("skips duplicates", () => {
    const result = validateArtworkSelection([png], [png]);
    expect(result.accepted).toEqual([]);
    expect(result.rejected).toEqual([{ name: "logo.png", reason: "Already added." }]);
  });

  it("returns plain metadata only, never file contents", () => {
    const withExtra = { ...png, name: "x.png", arrayBuffer: () => "secret" };
    const [accepted] = validateArtworkSelection([], [withExtra]).accepted;
    expect(Object.keys(accepted ?? {}).sort()).toEqual(["name", "size", "type"]);
  });
});

describe("display helpers", () => {
  it("neutralises control and bidi-override characters in names", () => {
    expect(displayFileName("logo‮gnp.exe")).toBe("logognp.exe");
    expect(displayFileName("\u0000\u0007")).toBe("Unnamed file");
    expect(displayFileName("a".repeat(500)).length).toBe(ARTWORK_POLICY.maxNameLength);
  });

  it("formats sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(120_000)).toBe("117 KB");
    expect(formatBytes(10 * 1024 * 1024)).toBe("10 MB");
    expect(formatBytes(1.5 * 1024 * 1024)).toBe("1.5 MB");
  });
});
