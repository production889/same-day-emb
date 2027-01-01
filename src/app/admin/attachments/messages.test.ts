import { describe, expect, it } from "vitest";

import { MAX_FILE_BYTES } from "@/domain/files";

import { fileProblem, uploadSummary } from "./messages";

describe("fileProblem", () => {
  it("lets good files through", () => {
    expect(fileProblem("logo.png", 2000)).toBeNull();
    expect(fileProblem("Left chest.DST", MAX_FILE_BYTES)).toBeNull();
  });
  it("says how big the file is and what the limit is", () => {
    expect(fileProblem("proof.pdf", 31 * 1024 * 1024)).toContain("Too big: 31.0 MB, and the limit is 25 MB.");
  });
  it("names the type it can't take, and how to fix a phone photo", () => {
    expect(fileProblem("IMG_1.heic", 2000)).toBe("HEIC photos aren't accepted. Save it as a JPG or PNG and add it again.");
    expect(fileProblem("run.exe", 2000)).toContain("EXE files aren't accepted.");
    expect(fileProblem("noextension", 2000)).toContain("Files without an ending");
  });
  it("catches an empty file", () => {
    expect(fileProblem("logo.png", 0)).toContain("empty");
  });
});

describe("uploadSummary", () => {
  it("counts what happened, with the ones needing a person last", () => {
    expect(uploadSummary(["done", "sending", "waiting", "refused", "failed"])).toBe("1 uploaded, 1 uploading, 1 waiting, 2 need a fix.");
    expect(uploadSummary(["done", "failed"])).toBe("1 uploaded, 1 needs a fix.");
    expect(uploadSummary([])).toBe("");
  });
});
