import { describe, expect, it } from "vitest";

import { ARTWORK_ACCEPT_ATTRIBUTE, MAX_FILE_BYTES, MAX_FILES_PER_UPLOAD, MAX_UPLOAD_BYTES, checkOrderFile, checkOrderFileName, checkUploadTotals, showsInPage } from "./artwork-files";

const ascii = (text: string) => new TextEncoder().encode(text);
const heic = new Uint8Array([0, 0, 0, 0x18, ...ascii("ftypheic"), 0, 0, 0, 0]);
const heif = new Uint8Array([0, 0, 0, 0x18, ...ascii("ftypmif1"), 0, 0, 0, 0]);
const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 1, 2]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);

describe("checkOrderFile", () => {
  it("keeps an iPhone photo as it was taken, as artwork", () => {
    expect(checkOrderFile("IMG_0412.HEIC", heic, 3_000_000, "artwork")).toEqual({ kind: "image", contentType: "image/heic", fileName: "IMG_0412.HEIC" });
    expect(checkOrderFile("IMG_0413.heif", heif, 3_000_000, "artwork")).toMatchObject({ contentType: "image/heif" });
    expect(checkOrderFile("IMG_0414.JPG", jpg, 9_000_000, "artwork")).toMatchObject({ kind: "image", contentType: "image/jpeg" });
  });
  it("leaves photos out of a design, which is copied to the quote when approved", () => {
    expect(checkOrderFile("IMG_0412.heic", heic, 3_000_000, "design")).toBe("type");
    expect(checkOrderFileName("IMG_0412.heic", 3_000_000, "design")).toBe("type");
  });
  it("refuses a renamed file", () => {
    expect(checkOrderFile("fake.heic", jpg, 10, "artwork")).toBe("type");
    expect(checkOrderFile("fake.heic", ascii("ftypqt  ......"), 10, "artwork")).toBe("type");
    expect(checkOrderFile("fake.jpg", png, 10, "artwork")).toBe("type");
    expect(checkOrderFile("run.exe", png, 10, "artwork")).toBe("type");
  });
  it("refuses empty files and files over the limit", () => {
    expect(checkOrderFileName("a.heic", 0, "artwork")).toBe("empty");
    expect(checkOrderFileName("a.heic", MAX_FILE_BYTES + 1, "artwork")).toBe("size");
    expect(checkOrderFileName("a.jpg", MAX_FILE_BYTES + 1, "artwork")).toBe("size");
    expect(checkOrderFileName("a.jpg", MAX_FILE_BYTES, "artwork")).toMatchObject({ kind: "image" });
  });
});

describe("checkUploadTotals", () => {
  it("allows ten files up to the limit in all", () => {
    expect(checkUploadTotals(Array.from({ length: MAX_FILES_PER_UPLOAD }, () => MAX_UPLOAD_BYTES / MAX_FILES_PER_UPLOAD))).toBeNull();
  });
  it("says why an upload is refused", () => {
    expect(checkUploadTotals([])).toBe("none");
    expect(checkUploadTotals(Array.from({ length: MAX_FILES_PER_UPLOAD + 1 }, () => 1))).toBe("too-many");
    expect(checkUploadTotals([MAX_UPLOAD_BYTES, 1])).toBe("too-big");
  });
});

describe("what opens in the page", () => {
  it("shows PNG and JPEG only", () => {
    expect(showsInPage("image/png") && showsInPage("image/jpeg")).toBe(true);
    expect(showsInPage("image/heic") || showsInPage("application/octet-stream") || showsInPage("application/pdf")).toBe(false);
  });
  it("offers iPhone photos in the file picker", () => {
    expect(ARTWORK_ACCEPT_ATTRIBUTE).toContain(".heic");
    expect(ARTWORK_ACCEPT_ATTRIBUTE).toContain("image/heic");
    expect(ARTWORK_ACCEPT_ATTRIBUTE).toContain(".dst");
  });
});
