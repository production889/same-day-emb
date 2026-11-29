"use client";

import { ImagePlus, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PriceEstimate } from "@/domain/pricing";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Set on AI preview messages. These are shown in the chat but not sent back to the server. */
  image?: string;
}

interface MockupSpec {
  category: string;
  color: string;
  placement: string | null;
  method: string | null;
}

interface IntakeResponse {
  reply?: string;
  complete?: boolean;
  estimate?: PriceEstimate | null;
  mockupSpec?: MockupSpec | null;
  error?: string;
}

const OPENING: ChatMessage = {
  role: "assistant",
  content: "Hey! What are we making? Tell me what you need, how many, and when you need it.",
};

const GENERIC_ERROR = "Something went wrong. Please try again.";
const MAX_LOGO_FILE_BYTES = 10 * 1024 * 1024;
const MAX_LOGO_PIXELS = 1024;
/** The server accepts logos up to 3 MB; base64 text is a third larger than the bytes. */
const MAX_LOGO_DATA_URL_CHARS = 3_900_000;
const MAX_PREVIEWS = 3;
const LOGO_TYPES = ["image/png", "image/jpeg"];

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const wholeDollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** crypto.randomUUID is missing on plain-http LAN addresses, so build the id by hand there. */
function newConversationId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Redraws the logo as a PNG no larger than 1024px. Keeps uploads small and strips anything that is not pixels. */
async function logoToPngDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    // Shrink further if a very detailed image is still too large to upload.
    for (const maxPixels of [MAX_LOGO_PIXELS, 768, 512]) {
      const scale = Math.min(1, maxPixels / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is not available");
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/png");
      if (dataUrl.length <= MAX_LOGO_DATA_URL_CHARS) return dataUrl;
    }
    throw new Error("Logo is too detailed to upload");
  } finally {
    bitmap.close();
  }
}

export function IntakeChat() {
  const [messages, setMessages] = useState<ChatMessage[]>([OPENING]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<PriceEstimate | null>(null);
  const [logoName, setLogoName] = useState<string | null>(null);

  // Handlers run across awaits, so the latest values live in refs.
  const messagesRef = useRef<ChatMessage[]>([OPENING]);
  const conversationIdRef = useRef<string | null>(null);
  const logoRef = useRef<string | null>(null);
  const mockupShownRef = useRef(false);
  const previewCountRef = useRef(0);
  const lastPreviewKeyRef = useRef<string | null>(null);
  const endRef = useRef<HTMLLIElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, drawing]);

  function push(message: ChatMessage) {
    messagesRef.current = [...messagesRef.current, message];
    setMessages(messagesRef.current);
  }

  function conversationId(): string {
    conversationIdRef.current ??= newConversationId();
    return conversationIdRef.current;
  }

  async function drawPreview(spec: MockupSpec) {
    const logo = logoRef.current;
    const key = JSON.stringify(spec);
    if (!logo || key === lastPreviewKeyRef.current || previewCountRef.current >= MAX_PREVIEWS) return;
    lastPreviewKeyRef.current = key;
    previewCountRef.current += 1;
    setDrawing(true);

    try {
      const response = await fetch("/api/mockup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: conversationId(), logo, spec }),
      });
      const data = (await response.json()) as { image?: string; error?: string };
      if (!response.ok || typeof data.image !== "string" || !data.image.startsWith("data:image/jpeg;base64,")) {
        throw new Error(data.error ?? "We couldn't create a preview just now. Our team will send a proof with your quote.");
      }
      mockupShownRef.current = true;
      push({ role: "assistant", content: "Preview of your logo on the garment", image: data.image });
      push({ role: "assistant", content: "Here's a quick preview. Does this look right?" });
    } catch (caught) {
      push({
        role: "assistant",
        content: caught instanceof Error ? caught.message : "We couldn't create a preview just now.",
      });
    } finally {
      setDrawing(false);
    }
  }

  async function submit(text: string) {
    push({ role: "user", content: text });
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: conversationId(),
          artworkAttached: logoRef.current !== null,
          mockupShown: mockupShownRef.current,
          messages: messagesRef.current
            .filter((message) => message.image === undefined)
            .map(({ role, content }) => ({ role, content })),
        }),
      });
      const data = (await response.json()) as IntakeResponse;
      if (!response.ok || typeof data.reply !== "string") throw new Error(data.error ?? GENERIC_ERROR);

      push({ role: "assistant", content: data.reply });
      setEstimate(data.estimate ?? null);
      if (data.complete) setDone(true);
      if (data.mockupSpec) void drawPreview(data.mockupSpec);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }

  function onSend(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || busy || done) return;
    setDraft("");
    void submit(text);
  }

  async function onLogoChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy || done) return;
    setError(null);

    if (!LOGO_TYPES.includes(file.type)) {
      setError("Please attach your logo as a PNG or JPG file.");
      return;
    }
    if (file.size > MAX_LOGO_FILE_BYTES) {
      setError("That file is over 10 MB. Please attach a smaller version.");
      return;
    }

    try {
      logoRef.current = await logoToPngDataUrl(file);
    } catch {
      setError("We couldn't open that image. Please try a different PNG or JPG file.");
      return;
    }
    // A new logo gets a new preview, even for the same garment.
    lastPreviewKeyRef.current = null;
    setLogoName(file.name.slice(0, 60));
    void submit("I've attached my logo.");
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-charcoal shadow-2xl shadow-black/50">
      <ol aria-live="polite" className="flex max-h-[32rem] flex-col gap-3 overflow-y-auto p-5 sm:p-8">
        {messages.map((message, index) => (
          <li
            key={index}
            className={
              message.role === "user"
                ? "ml-auto max-w-[85%] rounded-xl bg-lime px-4 py-3 text-ink"
                : "mr-auto max-w-[85%] rounded-xl border border-line-strong bg-raised/60 px-4 py-3"
            }
          >
            {message.image ? (
              <figure>
                {/* A data URL from our own server; next/image adds nothing here. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={message.image} alt={message.content} className="w-full max-w-sm rounded-lg" />
                <figcaption className="mt-2 text-xs leading-relaxed text-slate">
                  AI-generated preview. Colors, size and small details are approximate. Our team sends the final proof.
                </figcaption>
              </figure>
            ) : (
              message.content
            )}
          </li>
        ))}
        {drawing ? (
          <li className="mr-auto flex items-center gap-2.5 rounded-xl border border-line-strong bg-raised/60 px-4 py-3 text-slate">
            <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
            Creating a preview of your logo. This can take up to a minute.
          </li>
        ) : null}
        <li ref={endRef} aria-hidden="true" />
      </ol>

      {estimate ? (
        <section aria-label="Starting estimate" className="border-t border-line bg-ink/40 p-5 sm:px-8">
          <p className="text-sm font-semibold text-lime">Starting estimate</p>
          <p className="mt-1 text-xl font-semibold">
            {dollars.format(estimate.perPieceLow)} to {dollars.format(estimate.perPieceHigh)} each
          </p>
          <p className="mt-1 text-sm text-slate">
            About {wholeDollars.format(estimate.totalLow)} to {wholeDollars.format(estimate.totalHigh)} for{" "}
            {estimate.quantity} pieces, with {estimate.decorationMethod === "embroidery" ? "embroidery" : "a DTF print"}{" "}
            in one location. Suggested garment: {estimate.suggestedStyle}.
            {estimate.setupFee > 0 ? ` Includes a one-time ${wholeDollars.format(estimate.setupFee)} digitizing fee.` : ""}
            {estimate.rushLabel ? ` ${estimate.rushLabel} pricing (+${estimate.rushPercent}%) is included.` : ""}
          </p>
          <p className="mt-2 text-xs leading-relaxed text-slate">
            This is an estimate, not a final price. A person reviews your request and confirms the price and timing
            before you pay anything.
          </p>
        </section>
      ) : null}

      {done ? (
        <p className="border-t border-line bg-ink/40 p-5 text-sm text-slate sm:px-8">
          Thanks. Your request is with our team, and a person will send your final quote.
        </p>
      ) : (
        <form onSubmit={onSend} className="flex flex-wrap items-center gap-3 border-t border-line bg-ink/40 p-5 sm:px-8">
          <label
            className={`flex h-12 cursor-pointer items-center gap-2 rounded-lg border border-line-strong px-3.5 text-sm font-semibold transition-colors hover:border-lime hover:text-lime ${
              busy ? "pointer-events-none opacity-50" : ""
            }`}
          >
            <ImagePlus aria-hidden="true" className="size-4" />
            {logoName ? "Change logo" : "Add logo"}
            <input type="file" accept="image/png,image/jpeg" disabled={busy} onChange={onLogoChosen} className="sr-only" />
          </label>
          <label htmlFor="intake-message" className="sr-only">
            Your message
          </label>
          <Input
            id="intake-message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={1000}
            disabled={busy}
            autoComplete="off"
            placeholder="Type your message"
            className="h-12 min-w-40 flex-1 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base"
          />
          <Button type="submit" size="xl" disabled={busy || draft.trim() === ""}>
            {busy ? <LoaderCircle aria-hidden="true" className="size-5 animate-spin" /> : "Send"}
          </Button>
        </form>
      )}

      {logoName && !done ? <p className="px-5 pb-3 text-xs text-slate sm:px-8">Logo attached: {logoName}</p> : null}

      {error ? (
        <p role="alert" className="px-5 pb-5 text-sm text-destructive sm:px-8">
          {error}
        </p>
      ) : null}

      <p className="px-5 pb-5 text-xs leading-relaxed text-slate sm:px-8">
        Your messages and any logo you attach are processed by an AI service to prepare your request and preview. A
        person reviews every request before any quote is final.
      </p>
    </div>
  );
}
