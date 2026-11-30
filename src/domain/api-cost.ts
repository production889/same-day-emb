import { IMAGE_RATES, TEXT_RATES } from "@/config/api-rates";

const PER_MILLION = 1_000_000;

export interface TextUsage {
  /** All prompt tokens, including the cached ones. */
  inputTokens: number;
  cachedInputTokens: number;
  /** Includes the model's reasoning tokens, which OpenAI bills as output. */
  outputTokens: number;
}

export interface ImageUsage {
  textInputTokens: number;
  imageInputTokens: number;
  outputTokens: number;
}

/** Cost in dollars of one chat or review call, or null when we have no price for that model. */
export function textCost(model: string, usage: TextUsage): number | null {
  const rates = TEXT_RATES[model];
  if (!rates) return null;
  const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
  const fresh = usage.inputTokens - cached;
  return (fresh * rates.input + cached * rates.cachedInput + usage.outputTokens * rates.output) / PER_MILLION;
}

/** Cost in dollars of one preview image. */
export function imageCost(usage: ImageUsage): number {
  return (
    (usage.textInputTokens * IMAGE_RATES.textInput +
      usage.imageInputTokens * IMAGE_RATES.imageInput +
      usage.outputTokens * IMAGE_RATES.imageOutput) /
    PER_MILLION
  );
}

const count = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

/** Reads the usage block of a Chat Completions response. Null when OpenAI sent none. */
export function readTextUsage(payload: unknown): TextUsage | null {
  const usage = (payload as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage || typeof usage !== "object") return null;
  const details = usage.prompt_tokens_details as Record<string, unknown> | undefined;
  return {
    inputTokens: count(usage.prompt_tokens),
    cachedInputTokens: count(details?.cached_tokens),
    outputTokens: count(usage.completion_tokens),
  };
}

/** Reads the usage block of an Images response. Null when OpenAI sent none. */
export function readImageUsage(payload: unknown): ImageUsage | null {
  const usage = (payload as { usage?: Record<string, unknown> } | null)?.usage;
  if (!usage || typeof usage !== "object") return null;
  const details = usage.input_tokens_details as Record<string, unknown> | undefined;
  const input = count(usage.input_tokens);
  const imageInput = Math.min(count(details?.image_tokens), input);
  return {
    // Without a breakdown, treat all input as text so the estimate is never zero by accident.
    textInputTokens: details ? count(details.text_tokens) : input,
    imageInputTokens: details ? imageInput : 0,
    outputTokens: count(usage.output_tokens),
  };
}
