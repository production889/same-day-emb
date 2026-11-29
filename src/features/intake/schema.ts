import { z } from "zod";

import { TIME_OF_DAY, usZipSchema } from "@/domain/project";

import {
  DEADLINE_PRESETS,
  MAX_DEADLINE_DAYS_AHEAD,
  addDays,
  isRealIsoDate,
  toIsoDate,
} from "./deadline";

export const DESCRIPTION_MIN = 12;
export const DESCRIPTION_MAX = 1000;

/**
 * Validation for the homepage project request.
 *
 * This runs in the browser for fast feedback. It is NOT a security control:
 * when a backend exists, the same schema must run again on the server before
 * anything is stored or forwarded (docs/SECURITY.md, "Input validation").
 *
 * `today` is injected so the rules are deterministic and testable.
 */
export function createProjectRequestSchema(today: Date) {
  const earliest = toIsoDate(today);
  const latest = toIsoDate(addDays(today, MAX_DEADLINE_DAYS_AHEAD));

  return z
    .object({
      description: z
        .string()
        .trim()
        .min(DESCRIPTION_MIN, "Add a bit more detail: what you need, how many, and by when.")
        .max(DESCRIPTION_MAX, `Keep the description under ${DESCRIPTION_MAX} characters.`),
      deadlinePreset: z.union([z.enum(DEADLINE_PRESETS), z.literal("")]),
      deadlineDate: z.string(),
      timeOfDay: z.enum(TIME_OF_DAY),
      zip: usZipSchema,
      artworkLater: z.boolean(),
    })
    .superRefine((value, ctx) => {
      if (value.deadlinePreset === "") {
        ctx.addIssue({
          code: "custom",
          path: ["deadlinePreset"],
          message: "Choose when you need it.",
        });
        return;
      }
      if (value.deadlinePreset !== "custom") return;

      if (!isRealIsoDate(value.deadlineDate)) {
        ctx.addIssue({ code: "custom", path: ["deadlineDate"], message: "Pick a delivery date." });
      } else if (value.deadlineDate < earliest) {
        ctx.addIssue({
          code: "custom",
          path: ["deadlineDate"],
          message: "That date has passed. Pick today or later.",
        });
      } else if (value.deadlineDate > latest) {
        ctx.addIssue({
          code: "custom",
          path: ["deadlineDate"],
          message: `Pick a date within the next ${MAX_DEADLINE_DAYS_AHEAD} days.`,
        });
      }
    });
}

export type ProjectRequestValues = z.infer<ReturnType<typeof createProjectRequestSchema>>;
