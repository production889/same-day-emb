/**
 * OpenAI prices used to estimate what each request costs. US dollars per one million tokens.
 *
 * These are estimates for the back office. The bill itself is on OpenAI's usage page, and prices change:
 * when OpenAI changes a price or the site switches model, update this file and RATES_CHECKED_ON.
 * Source: https://developers.openai.com/api/docs/pricing
 */
export const RATES_CHECKED_ON = "2026-11-30";

export interface TextRates {
  input: number;
  cachedInput: number;
  output: number;
}

/** Chat models, by the name sent to OpenAI. */
export const TEXT_RATES: Record<string, TextRates> = {
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, output: 0.5 },
};

/**
 * Image previews. The site does not name an image model unless OPENAI_IMAGE_MODEL is set, so OpenAI's
 * default is used and its exact name is not known here. These are the published GPT Image 2 family
 * rates. If the default is a different model, preview costs shown will be off; set OPENAI_IMAGE_MODEL
 * and put that model's rates here to make them exact.
 */
export const IMAGE_RATES = { textInput: 5, imageInput: 8, imageOutput: 30 } as const;
