import { describe, expect, it } from "vitest";

import { imageCost, readImageUsage, readTextUsage, textCost } from "./api-cost";

describe("API cost", () => {
  it("prices a chat call from its tokens", () => {
    // 1,000,000 fresh input at $0.10 + 1,000,000 output at $0.50
    expect(textCost("gpt-6-luna", { inputTokens: 1_000_000, cachedInputTokens: 0, outputTokens: 1_000_000 })).toBeCloseTo(0.6, 10);
    // a typical turn: 3,000 in, 400 out
    expect(textCost("gpt-6-luna", { inputTokens: 3_000, cachedInputTokens: 0, outputTokens: 400 })).toBeCloseTo(0.0005, 10);
  });

  it("charges cached input at the cached rate", () => {
    const cost = textCost("gpt-6-luna", { inputTokens: 1_000_000, cachedInputTokens: 1_000_000, outputTokens: 0 });
    expect(cost).toBeCloseTo(0.01, 10);
  });

  it("gives no price for a model it has no rates for", () => {
    expect(textCost("some-new-model", { inputTokens: 100, cachedInputTokens: 0, outputTokens: 100 })).toBeNull();
  });

  it("prices a preview image from its tokens", () => {
    expect(imageCost({ textInputTokens: 1_000_000, imageInputTokens: 0, outputTokens: 0 })).toBeCloseTo(5, 10);
    expect(imageCost({ textInputTokens: 0, imageInputTokens: 1_000_000, outputTokens: 0 })).toBeCloseTo(8, 10);
    expect(imageCost({ textInputTokens: 0, imageInputTokens: 0, outputTokens: 1_000_000 })).toBeCloseTo(30, 10);
  });

  it("reads usage from a chat response", () => {
    expect(readTextUsage({ usage: { prompt_tokens: 2500, completion_tokens: 300, prompt_tokens_details: { cached_tokens: 2000 } } })).toEqual({
      inputTokens: 2500,
      cachedInputTokens: 2000,
      outputTokens: 300,
    });
    expect(readTextUsage({ choices: [] })).toBeNull();
    expect(readTextUsage({ usage: { prompt_tokens: "lots", completion_tokens: -5 } })).toEqual({ inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 });
  });

  it("reads usage from an image response", () => {
    expect(readImageUsage({ usage: { input_tokens: 700, output_tokens: 440, input_tokens_details: { text_tokens: 200, image_tokens: 500 } } })).toEqual({
      textInputTokens: 200,
      imageInputTokens: 500,
      outputTokens: 440,
    });
    expect(readImageUsage({ usage: { input_tokens: 700, output_tokens: 440 } })).toEqual({ textInputTokens: 700, imageInputTokens: 0, outputTokens: 440 });
    expect(readImageUsage({ data: [] })).toBeNull();
  });
});
