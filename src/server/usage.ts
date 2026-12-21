import "server-only";

import { imageCost, textCost, type ImageUsage, type TextUsage } from "@/domain/api-cost";

import { insertApiUsage, type ApiUsageKind } from "./db";

/**
 * Records one OpenAI call for the spend page. Best effort: tracking must never break a chat, so
 * nothing here throws.
 */
export async function recordTextUsage(kind: Extract<ApiUsageKind, "chat" | "review" | "followup" | "email" | "invoice">, quoteId: string | null, model: string, usage: TextUsage | null): Promise<void> {
  try {
    await insertApiUsage({
      quoteId,
      kind,
      model,
      inputTokens: usage?.inputTokens ?? 0,
      cachedInputTokens: usage?.cachedInputTokens ?? 0,
      imageInputTokens: 0,
      outputTokens: usage?.outputTokens ?? 0,
      costUsd: usage ? textCost(model, usage) : null,
    });
  } catch (error) {
    console.error("usage record failed:", error instanceof Error ? error.name : "unknown error");
  }
}

export async function recordImageUsage(quoteId: string | null, model: string, usage: ImageUsage | null): Promise<void> {
  try {
    await insertApiUsage({
      quoteId,
      kind: "mockup",
      model,
      inputTokens: usage?.textInputTokens ?? 0,
      cachedInputTokens: 0,
      imageInputTokens: usage?.imageInputTokens ?? 0,
      outputTokens: usage?.outputTokens ?? 0,
      costUsd: usage ? imageCost(usage) : null,
    });
  } catch (error) {
    console.error("usage record failed:", error instanceof Error ? error.name : "unknown error");
  }
}
