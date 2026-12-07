import { describe, expect, it } from "vitest";

import { MAX_FILE_BYTES, checkFile, formatBytes, safeFileName } from "./files";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const pdf = new TextEncoder().encode("%PDF-1.7 ...");

describe("checkFile", () => {
  it("accepts images, PDFs, embroidery and vector files", () => {
    expect(checkFile("logo.PNG", png)).toEqual({ kind: "image", contentType: "image/png", fileName: "logo.PNG" });
    expect(checkFile("photo.jpg", jpg)).toMatchObject({ kind: "image" });
    expect(checkFile("proof.pdf", pdf)).toMatchObject({ kind: "pdf" });
    expect(checkFile("Hacienda left chest.dst", new Uint8Array([1, 2]))).toMatchObject({ kind: "embroidery", contentType: "application/octet-stream" });
    expect(checkFile("logo.ai", new Uint8Array([1]))).toMatchObject({ kind: "vector" });
    expect(checkFile("logo.svg", new TextEncoder().encode("<svg><script/></svg>"))).toMatchObject({ kind: "vector", contentType: "application/octet-stream" });
  });
  it("refuses other types and renamed files", () => {
    expect(checkFile("run.exe", new Uint8Array([1]))).toBe("type");
    expect(checkFile("page.html", new Uint8Array([1]))).toBe("type");
    expect(checkFile("fake.png", jpg)).toBe("type");
    expect(checkFile("fake.pdf", png)).toBe("type");
    expect(checkFile("noextension", png)).toBe("type");
  });
  it("refuses empty and too-large files", () => {
    expect(checkFile("a.dst", new Uint8Array(0))).toBe("empty");
    expect(checkFile("a.dst", new Uint8Array(MAX_FILE_BYTES + 1))).toBe("size");
  });
});

describe("safeFileName", () => {
  it("drops folders and odd characters", () => {
    expect(safeFileName("C:\\art\\Don Juan (final)!.dst")).toBe("Don Juan final.dst");
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("...")).toBe("file");
  });
});

describe("formatBytes", () => {
  it("reads well", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
