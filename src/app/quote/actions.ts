"use server";

import { headers } from "next/headers";

import { checkFile } from "@/domain/files";
import { MAX_REQUEST_FILE_BYTES, MAX_REQUEST_FILES, parseQuoteRequest, type QuoteRequestField } from "@/domain/quote-request";
import { createFormQuote, type RequestFile } from "@/server/quote-request";
import { LIMITS, isLimited } from "@/server/rate-limit";

export interface QuoteRequestState {
  sent: boolean;
  error: string | null;
  fieldErrors: Partial<Record<QuoteRequestField, string>>;
}

const failed = (error: string, fieldErrors: QuoteRequestState["fieldErrors"] = {}): QuoteRequestState => ({ sent: false, error, fieldErrors });

/** Anyone can send this form, so it is rate limited and every field is checked here. */
export async function sendQuoteRequestAction(_previous: QuoteRequestState, form: FormData): Promise<QuoteRequestState> {
  // A field people never see. Bots that fill in every field get a thank-you and nothing is saved.
  if (typeof form.get("website") === "string" && form.get("website") !== "") return { sent: true, error: null, fieldErrors: {} };

  const parsed = parseQuoteRequest(form);
  if (!parsed.ok) return failed("Please check the highlighted fields.", parsed.errors);

  const uploads = form.getAll("attachments").filter((value): value is File => value instanceof File && value.size > 0);
  if (uploads.length > MAX_REQUEST_FILES) return failed(`Please attach at most ${MAX_REQUEST_FILES} files.`);
  if (uploads.reduce((sum, file) => sum + file.size, 0) > MAX_REQUEST_FILE_BYTES) return failed("Your files are too large together. Please attach smaller files, up to 3.5 MB in all.");
  const files: RequestFile[] = [];
  for (const upload of uploads) {
    const bytes = new Uint8Array(await upload.arrayBuffer());
    const checked = checkFile(upload.name, bytes);
    if (typeof checked === "string") return failed(`We can't accept "${upload.name}". Please attach a JPG, PNG, PDF, SVG, AI, EPS or embroidery file.`);
    files.push({ ...checked, bytes });
  }

  if (await isLimited(LIMITS.quoteForm, await headers())) return failed("Too many requests in a short time. Please wait a little and try again.");

  try {
    await createFormQuote(parsed.request, files);
  } catch (error) {
    console.error("quote request failed:", error instanceof Error ? error.name : "unknown error");
    return failed("We couldn't send your request just now. Please try again in a minute.");
  }
  return { sent: true, error: null, fieldErrors: {} };
}
