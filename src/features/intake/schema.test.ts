import { describe, expect, it } from "vitest";

import { createProjectRequestSchema } from "./schema";

const today = new Date(2026, 10, 22); // 22 Nov 2026, local
const schema = createProjectRequestSchema(today);

const valid = {
  description: "100 embroidered hats delivered to Los Angeles",
  deadlinePreset: "tomorrow",
  deadlineDate: "",
  timeOfDay: "morning",
  zip: "92408",
  artworkLater: false,
} as const;

function errorPaths(input: unknown): string[] {
  const result = schema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("project request schema", () => {
  it("accepts a complete request", () => {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse({ ...valid, zip: "92408-1234" }).success).toBe(true);
  });

  it("requires a meaningful, bounded description", () => {
    expect(errorPaths({ ...valid, description: "   hats   " })).toEqual(["description"]);
    expect(errorPaths({ ...valid, description: "x".repeat(1001) })).toEqual(["description"]);
  });

  it("trims the description", () => {
    const parsed = schema.parse({ ...valid, description: `  ${valid.description}  ` });
    expect(parsed.description).toBe(valid.description);
  });

  it.each(["", "9240", "924080", "abcde", "92408-12", "92408 1234", "<script>"])(
    "rejects ZIP %j",
    (zip) => {
      expect(errorPaths({ ...valid, zip })).toEqual(["zip"]);
    },
  );

  it("requires a deadline choice", () => {
    expect(errorPaths({ ...valid, deadlinePreset: "" })).toEqual(["deadlinePreset"]);
    expect(errorPaths({ ...valid, deadlinePreset: "yesterday" })).toEqual(["deadlinePreset"]);
  });

  it("validates a custom date", () => {
    const custom = { ...valid, deadlinePreset: "custom" };
    expect(errorPaths({ ...custom, deadlineDate: "" })).toEqual(["deadlineDate"]);
    expect(errorPaths({ ...custom, deadlineDate: "2026-02-30" })).toEqual(["deadlineDate"]);
    expect(errorPaths({ ...custom, deadlineDate: "2026-11-21" })).toEqual(["deadlineDate"]);
    expect(errorPaths({ ...custom, deadlineDate: "2028-01-01" })).toEqual(["deadlineDate"]);
    expect(errorPaths({ ...custom, deadlineDate: "2026-11-22" })).toEqual([]);
  });

  it("rejects unknown time-of-day values and wrong types", () => {
    expect(errorPaths({ ...valid, timeOfDay: "midnight" })).toEqual(["timeOfDay"]);
    expect(errorPaths({ ...valid, artworkLater: "yes" })).toEqual(["artworkLater"]);
    expect(schema.safeParse(null).success).toBe(false);
  });
});
