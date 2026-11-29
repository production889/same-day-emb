"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { runConversationReview } from "@/server/ai/review";
import { requireAdmin } from "@/server/auth";
import { approvePendingSuggestions, decideSuggestion } from "@/server/db";

const PAGE = "/admin/review";

export async function runReviewAction(): Promise<void> {
  await requireAdmin();
  let notice: string;
  try {
    notice = (await runConversationReview()) === null ? "no-chats" : "done";
  } catch (error) {
    console.error("conversation review failed:", error instanceof Error ? error.message : "unknown error");
    notice = "failed";
  }
  redirect(`${PAGE}?notice=${notice}`);
}

const decisionSchema = z.object({
  id: z.coerce.number().int().positive(),
  decision: z.enum(["approved", "dismissed"]),
});

/** Approves every suggestion still waiting in one review. */
export async function approveAllAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const reviewId = z.coerce.number().int().positive().safeParse(formData.get("reviewId"));
  if (reviewId.success) await approvePendingSuggestions(reviewId.data);
  redirect(PAGE);
}

/** Approve or dismiss a suggestion, or switch off guidance that was approved earlier. */
export async function decideSuggestionAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const parsed = decisionSchema.safeParse({ id: formData.get("id"), decision: formData.get("decision") });
  if (parsed.success) await decideSuggestion(parsed.data.id, parsed.data.decision);
  redirect(PAGE);
}
