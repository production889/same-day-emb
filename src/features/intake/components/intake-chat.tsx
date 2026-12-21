"use client";

import { Camera, LoaderCircle, Paperclip } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { landing, starterPrompts } from "@/config/site";
import type { PriceEstimate } from "@/domain/pricing";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  /** Set on AI preview messages. These are shown in the chat but not sent back to the server. */
  image?: string;
  /** Set on status messages from the shop (quote approved, payment link). Not sent back to the server. */
  link?: { href: string; label: string };
}

/** Sent back to the server unchanged. "customer-item" previews also need the customer's item photo. */
interface MockupSpec {
  kind: "our-garment" | "customer-item";
  [detail: string]: string | null;
}

/** What the customer has given so far. Only the name is asked for up front. */
interface ContactDetails {
  name: string;
  email?: string;
  phone?: string;
}

/** After this many customer messages, the chat offers the phone number box. */
const PHONE_PROMPT_AFTER_MESSAGES = 2;
const MAX_MESSAGES_SENT = 40;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const isPhone = (value: string) => {
  const digits = value.replace(/\D/g, "").length;
  return digits >= 10 && digits <= 15;
};

interface ResumeResponse {
  resumable?: boolean;
  messages?: Array<{ role: "user" | "assistant"; content: string }>;
  name?: string | null;
  hasPhone?: boolean;
  artworkAttached?: boolean;
  itemPhotoAttached?: boolean;
  mockupShown?: boolean;
}

interface StatusResponse {
  stage?: "unknown" | "reviewing" | "approved" | "ready-to-pay" | "paid";
  quoteUrl?: string | null;
  payUrl?: string | null;
}

/** Where a finished request's id is kept, so a returning visitor is shown their payment link. */
const SAVED_REQUEST_KEY = "sde-request";
const STATUS_POLL_MS = 20_000;
const STATUS_POLL_LIMIT = 90;

function readSavedRequest(): string | null {
  try {
    const value = window.localStorage.getItem(SAVED_REQUEST_KEY);
    return value && /^[0-9a-f-]{36}$/.test(value) ? value : null;
  } catch {
    return null;
  }
}

function saveRequest(id: string | null): void {
  try {
    if (id === null) window.localStorage.removeItem(SAVED_REQUEST_KEY);
    else window.localStorage.setItem(SAVED_REQUEST_KEY, id);
  } catch {
    // Storage is a convenience only.
  }
}

interface IntakeResponse {
  reply?: string;
  complete?: boolean;
  needsContact?: boolean;
  missingContact?: Array<"email" | "phone">;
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
/** The server accepts logos up to 2.25 MB and item photos up to 700 KB; base64 text is a third larger than the bytes. */
const MAX_LOGO_DATA_URL_CHARS = 2_900_000;
const MAX_ITEM_PHOTO_DATA_URL_CHARS = 900_000;
const MAX_PHOTO_FILE_BYTES = 25 * 1024 * 1024;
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

/** Redraws a photo of the customer's item as a JPEG small enough to upload. Also drops location data stored in the photo. */
async function photoToJpegDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    for (const [maxPixels, quality] of [
      [1024, 0.85],
      [1024, 0.7],
      [768, 0.7],
      [512, 0.6],
    ] as const) {
      const scale = Math.min(1, maxPixels / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas is not available");
      // JPEG has no transparency, so start from white.
      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.startsWith("data:image/jpeg;base64,") && dataUrl.length <= MAX_ITEM_PHOTO_DATA_URL_CHARS)
        return dataUrl;
    }
    throw new Error("Photo is too large to upload");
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
  const [itemPhotoName, setItemPhotoName] = useState<string | null>(null);
  const [needsContact, setNeedsContact] = useState(false);
  const [contactDraft, setContactDraft] = useState({ name: "", email: "", phone: "" });
  /** What the final form still has to ask for. */
  const [missingContact, setMissingContact] = useState<Array<"email" | "phone">>(["email", "phone"]);
  /** The customer saved or waved off the phone box that appears partway through. */
  const [phoneSettled, setPhoneSettled] = useState(false);
  /** The first message waits here while the customer fills in the contact form. */
  const [pendingText, setPendingText] = useState<string | null>(null);
  /** A request from an earlier visit that now has a quote or payment link. */
  const [earlier, setEarlier] = useState<StatusResponse | null>(null);

  // Handlers run across awaits, so the latest values live in refs.
  const messagesRef = useRef<ChatMessage[]>([OPENING]);
  const conversationIdRef = useRef<string | null>(null);
  const logoRef = useRef<string | null>(null);
  const itemPhotoRef = useRef<string | null>(null);
  const contactRef = useRef<ContactDetails | null>(null);
  const mockupShownRef = useRef(false);
  const previewCountRef = useRef(0);
  const lastPreviewKeyRef = useRef<string | null>(null);
  const endRef = useRef<HTMLLIElement | null>(null);
  const lastStageRef = useRef<string | null>(null);
  /** For a chat reopened from a follow-up link: what the customer had already attached. */
  const resumedRef = useRef({ artworkAttached: false, itemPhotoAttached: false, mockupShown: false });

  // Before the first message the card is only the composer. After it, the conversation opens above.
  const started = messages.length > 1;
  // Two full-width forms: the name before the chat starts, and whatever is still missing at the end.
  const askName = !done && pendingText !== null;
  const askRest = !done && !askName && needsContact;
  const askContact = askName || askRest;
  const customerMessages = messages.filter((message) => message.role === "user" && message.image === undefined).length;
  // Partway through, a small optional box for a phone number sits above the composer.
  const offerPhone =
    started && !done && !askContact && !busy && !phoneSettled && customerMessages >= PHONE_PROMPT_AFTER_MESSAGES;

  useEffect(() => {
    if (messagesRef.current.length > 1) endRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages, drawing]);

  function push(message: ChatMessage) {
    messagesRef.current = [...messagesRef.current, message];
    setMessages(messagesRef.current);
  }

  async function fetchStatus(id: string): Promise<StatusResponse | null> {
    try {
      const response = await fetch(`/api/intake/status?conversationId=${id}`);
      return response.ok ? ((await response.json()) as StatusResponse) : null;
    } catch {
      return null;
    }
  }

  // A follow-up link (?resume=<id>) reopens an unfinished chat where the customer stopped.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("resume");
    if (id === null || !/^[0-9a-f-]{36}$/.test(id)) return;
    let cancelled = false;
    void fetch(`/api/intake/resume?conversationId=${id}`)
      .then((response) => (response.ok ? (response.json() as Promise<ResumeResponse>) : null))
      .then((data) => {
        if (cancelled || data === null) return;
        // The id stays out of the address bar and the browser history once it has been used.
        window.history.replaceState(null, "", window.location.pathname);
        if (data.resumable !== true) {
          // Finished since the message was sent: let the usual check show their quote or payment link.
          void fetchStatus(id).then((status) => {
            if (!cancelled && status !== null && (status.stage === "approved" || status.stage === "ready-to-pay")) setEarlier(status);
          });
          return;
        }
        conversationIdRef.current = id;
        if (data.name) contactRef.current = { name: data.name };
        resumedRef.current = {
          artworkAttached: data.artworkAttached === true,
          itemPhotoAttached: data.itemPhotoAttached === true,
          mockupShown: data.mockupShown === true,
        };
        if (data.hasPhone === true) setPhoneSettled(true);
        const earlierTurns = (data.messages ?? []).map((turn) => ({ role: turn.role, content: turn.content }));
        const restored: ChatMessage[] = [
          ...(earlierTurns[0]?.role === "assistant" ? [] : [OPENING]),
          ...earlierTurns,
          { role: "assistant", content: data.name ? `Welcome back, ${data.name.split(" ")[0]}. We can pick up right where you left off.` : "Welcome back. We can pick up right where you left off." },
        ];
        messagesRef.current = restored;
        setMessages(restored);
      })
      .catch(() => {
        // The page still works as a fresh chat.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // A visitor who comes back after the owner approved their quote is shown the link straight away.
  useEffect(() => {
    const id = readSavedRequest();
    if (id === null) return;
    let cancelled = false;
    void fetchStatus(id).then((status) => {
      if (cancelled || status === null) return;
      if (status.stage === "paid" || status.stage === "unknown") saveRequest(null);
      else if (status.stage === "approved" || status.stage === "ready-to-pay") setEarlier(status);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Once a request is finished, keep checking on it so the payment link arrives in the chat.
  useEffect(() => {
    if (!done || conversationIdRef.current === null) return;
    const id = conversationIdRef.current;
    saveRequest(id);
    let polls = 0;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      polls += 1;
      if (polls > STATUS_POLL_LIMIT) return window.clearInterval(timer);
      void fetchStatus(id).then((status) => {
        if (status === null || !status.stage || status.stage === lastStageRef.current) return;
        const stage = status.stage;
        if (stage === "approved" && status.quoteUrl) {
          push({
            role: "assistant",
            content: "Good news: our team approved your quote.",
            link: { href: status.quoteUrl, label: "View your quote" },
          });
        } else if (stage === "ready-to-pay" && status.payUrl) {
          push({
            role: "assistant",
            content: "Your order is ready for payment. Here is your secure payment link.",
            link: { href: status.payUrl, label: "Pay securely" },
          });
        } else if (stage === "paid") {
          push({
            role: "assistant",
            content: "Payment received. Thank you! We'll be in touch with your final proof and timing.",
          });
          saveRequest(null);
          window.clearInterval(timer);
        } else {
          return;
        }
        lastStageRef.current = stage;
      });
    }, STATUS_POLL_MS);
    return () => window.clearInterval(timer);
  }, [done]);

  function conversationId(): string {
    conversationIdRef.current ??= newConversationId();
    return conversationIdRef.current;
  }

  async function drawPreview(spec: MockupSpec) {
    const logo = logoRef.current;
    const itemPhoto = spec.kind === "customer-item" ? itemPhotoRef.current : null;
    if (spec.kind === "customer-item" && !itemPhoto) return;
    const key = JSON.stringify(spec);
    if (!logo || key === lastPreviewKeyRef.current || previewCountRef.current >= MAX_PREVIEWS) return;
    lastPreviewKeyRef.current = key;
    previewCountRef.current += 1;
    setDrawing(true);

    try {
      const response = await fetch("/api/mockup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: conversationId(), logo, spec, ...(itemPhoto ? { itemPhoto } : {}) }),
      });
      const data = (await response.json()) as { image?: string; error?: string };
      if (!response.ok || typeof data.image !== "string" || !data.image.startsWith("data:image/jpeg;base64,")) {
        throw new Error(
          data.error ?? "We couldn't create a preview just now. Our team will send a proof with your quote.",
        );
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
    // Contact details come first: hold the message until the form is filled in.
    if (contactRef.current === null) {
      setError(null);
      setPendingText(text);
      return;
    }
    push({ role: "user", content: text });
    setBusy(true);
    setError(null);

    try {
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: conversationId(),
          artworkAttached: logoRef.current !== null || resumedRef.current.artworkAttached,
          mockupShown: mockupShownRef.current || resumedRef.current.mockupShown,
          itemPhotoAttached: itemPhotoRef.current !== null || resumedRef.current.itemPhotoAttached,
          ...(contactRef.current ? { contact: contactRef.current } : {}),
          messages: messagesRef.current
            .filter((message) => message.image === undefined && message.link === undefined)
            .map(({ role, content }) => ({ role, content }))
            // The server takes at most 40 messages; a long or reopened chat sends its most recent ones.
            .slice(-MAX_MESSAGES_SENT),
        }),
      });
      const data = (await response.json()) as IntakeResponse;
      if (!response.ok || typeof data.reply !== "string") throw new Error(data.error ?? GENERIC_ERROR);

      push({ role: "assistant", content: data.reply });
      setEstimate(data.estimate ?? null);
      if (data.complete) setDone(true);
      setNeedsContact(data.needsContact === true);
      if (data.needsContact === true)
        setMissingContact(data.missingContact?.length ? data.missingContact : ["email", "phone"]);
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

  /** Enter sends, Shift+Enter starts a new line. */
  function onDraftKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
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

  /** The name form before the chat, and the email and phone form at the end. */
  function onContactSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || done) return;
    if (askName) {
      const name = contactDraft.name.trim();
      if (name === "") {
        setError("Please enter your name.");
        return;
      }
      contactRef.current = { name };
      const text = pendingText ?? "Hi";
      setPendingText(null);
      void submit(text);
      return;
    }
    const current = contactRef.current;
    if (current === null) return;
    const email = contactDraft.email.trim();
    const phone = contactDraft.phone.trim();
    if (missingContact.includes("email") && !EMAIL_PATTERN.test(email)) {
      setError("Please enter a valid email address.");
      return;
    }
    if (missingContact.includes("phone") && !isPhone(phone)) {
      setError("Please enter a phone number with its area code.");
      return;
    }
    contactRef.current = {
      ...current,
      ...(missingContact.includes("email") ? { email } : {}),
      ...(missingContact.includes("phone") ? { phone } : {}),
    };
    setNeedsContact(false);
    void submit("I've added my contact details.");
  }

  /** The optional phone box partway through. Saved straight away, so it is on file even if they leave. */
  function onPhoneSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const phone = contactDraft.phone.trim();
    if (!isPhone(phone)) {
      setError("Please enter a phone number with its area code, or choose Not now.");
      return;
    }
    setError(null);
    if (contactRef.current !== null) contactRef.current = { ...contactRef.current, phone };
    setPhoneSettled(true);
    if (conversationIdRef.current !== null) {
      void fetch("/api/intake/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: conversationIdRef.current, phone }),
      }).catch(() => {
        // The number also goes with the next message, so a failed save here loses nothing.
      });
    }
  }

  /** Back from the contact form to the composer, with the held message restored. */
  function onContactBack() {
    if (pendingText !== null && logoRef.current === null) setDraft(pendingText);
    setPendingText(null);
    setNeedsContact(false);
    setError(null);
  }

  async function onItemPhotoChosen(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy || done) return;
    setError(null);

    if (!file.type.startsWith("image/")) {
      setError("Please attach a photo of your item.");
      return;
    }
    if (file.size > MAX_PHOTO_FILE_BYTES) {
      setError("That photo is over 25 MB. Please attach a smaller one.");
      return;
    }

    try {
      itemPhotoRef.current = await photoToJpegDataUrl(file);
    } catch {
      setError("We couldn't open that photo. Please try a JPG or PNG photo.");
      return;
    }
    // A new photo gets a new preview.
    lastPreviewKeyRef.current = null;
    setItemPhotoName(file.name.slice(0, 60));
    void submit("I've attached a photo of my item.");
  }

  const uploadButtonClass = `flex min-h-11 cursor-pointer items-center gap-2 rounded-lg pr-2 text-sm text-slate transition-colors hover:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-lime ${
    busy ? "pointer-events-none opacity-50" : ""
  }`;
  const panelClass = "border-t border-line p-5 sm:px-6";

  return (
    <>
      {earlier && !started ? (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-strong bg-charcoal px-5 py-4 text-left text-sm"
        >
          <p className="font-semibold">
            {earlier.stage === "ready-to-pay"
              ? "Welcome back. Your order is ready for payment."
              : "Welcome back. Your quote is ready."}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {earlier.payUrl ? (
              <a
                href={earlier.payUrl}
                className="flex h-10 items-center rounded-xl bg-lime px-4 font-semibold text-ink hover:bg-lime-deep"
              >
                Pay securely
              </a>
            ) : null}
            {earlier.quoteUrl ? (
              <a href={earlier.quoteUrl} className="font-semibold underline-offset-4 hover:underline">
                View your quote
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="overflow-hidden rounded-2xl border border-line bg-charcoal shadow-[0_10px_40px_-12px_rgb(33_37_31/0.18)]">
        {started ? (
          <ol
            aria-live="polite"
            className="flex max-h-[30rem] flex-col gap-3 overflow-y-auto p-5 text-[0.9375rem] leading-relaxed sm:p-6"
          >
            {messages.map((message, index) => (
              <li
                key={index}
                className={
                  message.role === "user"
                    ? "ml-auto max-w-[85%] animate-rise rounded-2xl rounded-br-md bg-lime px-4 py-2.5 text-ink"
                    : "mr-auto max-w-[85%] animate-rise rounded-2xl rounded-bl-md bg-raised px-4 py-2.5"
                }
              >
                {message.image ? (
                  <figure>
                    {/* A data URL from our own server; next/image adds nothing here. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={message.image} alt={message.content} className="w-full max-w-sm rounded-lg" />
                    <figcaption className="mt-2 text-xs leading-relaxed text-slate">
                      AI-generated preview. Colors, size and small details are approximate. Our team sends the final
                      proof.
                    </figcaption>
                  </figure>
                ) : (
                  <>
                    {message.content}
                    {message.link ? (
                      <a
                        href={message.link.href}
                        className="mt-3 flex h-11 w-fit items-center rounded-xl bg-lime px-5 text-sm font-semibold text-ink hover:bg-lime-deep"
                      >
                        {message.link.label}
                      </a>
                    ) : null}
                  </>
                )}
              </li>
            ))}
            {busy ? (
              <li className="mr-auto flex items-center gap-2.5 rounded-2xl rounded-bl-md bg-raised px-4 py-2.5 text-slate">
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                <span className="sr-only">Writing a reply</span>
              </li>
            ) : null}
            {drawing ? (
              <li className="mr-auto flex items-center gap-2.5 rounded-2xl rounded-bl-md bg-raised px-4 py-2.5 text-slate">
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                Creating a preview of your logo. This can take up to a minute.
              </li>
            ) : null}
            <li ref={endRef} aria-hidden="true" />
          </ol>
        ) : null}

        {estimate ? (
          <section aria-label="Starting estimate" className={`${panelClass} bg-ink/60`}>
            <p className="text-xs font-semibold tracking-[0.08em] uppercase">Starting estimate</p>
            <p className="mt-1 text-xl font-semibold">
              {estimate.firstPiece !== null && estimate.eachAfter !== null
                ? `${dollars.format(estimate.firstPiece)} for the first, ${dollars.format(estimate.eachAfter)} each after`
                : `${dollars.format(estimate.perPieceLow)}${estimate.perPieceHigh > estimate.perPieceLow ? ` to ${dollars.format(estimate.perPieceHigh)}` : ""} each`}
            </p>
            <p className="mt-1 text-sm text-slate">
              About {wholeDollars.format(estimate.totalLow)}
              {estimate.totalHigh > estimate.totalLow ? ` to ${wholeDollars.format(estimate.totalHigh)}` : ""} for{" "}
              {estimate.quantity} {estimate.quantity === 1 ? "piece" : "pieces"}, with{" "}
              {estimate.decorationMethod === "embroidery" ? "embroidery" : "a DTF print"} in one location
              {estimate.suggestedStyle === null
                ? " on the items you bring."
                : `. Suggested garment: ${estimate.suggestedStyle}.`}
              {estimate.setupFee > 0
                ? ` Includes a one-time ${wholeDollars.format(estimate.setupFee)} logo setup fee, not charged again on reorders.`
                : ""}
              {estimate.rushLabel ? ` ${estimate.rushLabel} pricing (+${estimate.rushPercent}%) is included.` : ""}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate">
              This is an estimate, not a final price. A person reviews your request and confirms the price and timing
              before you pay anything.
            </p>
          </section>
        ) : null}

        {askContact ? (
          <form onSubmit={onContactSubmit} className={started ? panelClass : "p-5 sm:px-6"}>
            <p className="font-semibold">
              {askName ? "First, what\u2019s your name?" : "Last step: where should we send your quote?"}
            </p>
            {askName && pendingText !== null && logoName === null ? (
              <p className="mt-1 text-sm text-slate">
                We&apos;ll pick up with your message right after: &ldquo;{pendingText}&rdquo;
              </p>
            ) : null}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {askName ? (
                <label className="flex flex-col gap-1.5 text-sm text-slate sm:col-span-2">
                  Name
                  <Input
                    value={contactDraft.name}
                    onChange={(event) => setContactDraft({ ...contactDraft, name: event.target.value })}
                    required
                    maxLength={80}
                    autoComplete="name"
                    disabled={busy}
                    className="h-12 rounded-lg border-line-strong bg-charcoal px-3.5 text-base text-foreground md:text-base dark:bg-charcoal"
                  />
                </label>
              ) : null}
              {askRest && missingContact.includes("email") ? (
                <label className="flex flex-col gap-1.5 text-sm text-slate">
                  Email
                  <Input
                    type="email"
                    value={contactDraft.email}
                    onChange={(event) => setContactDraft({ ...contactDraft, email: event.target.value })}
                    required
                    maxLength={120}
                    autoComplete="email"
                    disabled={busy}
                    className="h-12 rounded-lg border-line-strong bg-charcoal px-3.5 text-base text-foreground md:text-base dark:bg-charcoal"
                  />
                </label>
              ) : null}
              {askRest && missingContact.includes("phone") ? (
                <label className="flex flex-col gap-1.5 text-sm text-slate">
                  Mobile number
                  <Input
                    type="tel"
                    value={contactDraft.phone}
                    onChange={(event) => setContactDraft({ ...contactDraft, phone: event.target.value })}
                    required
                    maxLength={30}
                    autoComplete="tel"
                    disabled={busy}
                    className="h-12 rounded-lg border-line-strong bg-charcoal px-3.5 text-base text-foreground md:text-base dark:bg-charcoal"
                  />
                  <span className="text-xs text-slate">{landing.smsConsent}</span>
                </label>
              ) : null}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Button type="submit" size="xl" disabled={busy}>
                {busy ? (
                  <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />
                ) : askName ? (
                  "Start my quote"
                ) : (
                  "Send my request"
                )}
              </Button>
              <button
                type="button"
                onClick={onContactBack}
                disabled={busy}
                className="min-h-11 text-sm font-semibold underline-offset-4 hover:underline"
              >
                {askName ? "Back" : "I have more to add first"}
              </button>
            </div>
          </form>
        ) : done ? (
          <p className={`${panelClass} text-sm text-slate`}>
            Thanks. Our crew is reviewing your request now. We&apos;ll reach out if anything needs a change, then send
            your quote.
          </p>
        ) : (
          <>
            {offerPhone ? (
              <form onSubmit={onPhoneSubmit} className={`${panelClass} bg-ink/60`}>
                <label htmlFor="intake-phone" className="text-sm font-semibold">
                  What&apos;s the best number to reach you about this order?
                </label>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <Input
                    id="intake-phone"
                    type="tel"
                    value={contactDraft.phone}
                    onChange={(event) => setContactDraft({ ...contactDraft, phone: event.target.value })}
                    maxLength={30}
                    autoComplete="tel"
                    placeholder="Mobile number"
                    className="rounded-lg border-line-strong bg-charcoal px-3.5 text-base text-foreground md:text-base dark:bg-charcoal h-11 max-w-[14rem] flex-1"
                  />
                  <Button type="submit" size="md" className="h-11 px-5 text-[0.8125rem]">
                    Save
                  </Button>
                  <button
                    type="button"
                    onClick={() => setPhoneSettled(true)}
                    className="min-h-11 text-sm text-slate underline-offset-4 hover:underline"
                  >
                    Not now
                  </button>
                </div>
                <p className="mt-2 text-xs text-slate">{landing.smsConsent}</p>
              </form>
            ) : null}
            <form
              onSubmit={onSend}
              className={started ? "border-t border-line px-5 pt-4 pb-4 sm:px-6" : "px-5 pt-5 pb-4 sm:px-6"}
            >
              <label htmlFor="intake-message" className="sr-only">
                {started ? "Your message" : "Tell us what you need made, and when"}
              </label>
              <textarea
                id="intake-message"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onDraftKeyDown}
                rows={started ? 1 : 2}
                maxLength={1000}
                disabled={busy}
                autoComplete="off"
                placeholder={started ? "Type your message" : landing.composerPlaceholder}
                className="block field-sizing-content max-h-40 min-h-[1.75rem] w-full resize-none bg-transparent text-base leading-7 outline-none disabled:opacity-60"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <div className="flex flex-wrap items-center gap-x-4">
                  <label className={uploadButtonClass}>
                    <Paperclip aria-hidden="true" className="size-[1.125rem] -rotate-45 text-foreground" />
                    {logoName ? "Change artwork" : "Upload artwork"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      disabled={busy}
                      onChange={onLogoChosen}
                      className="sr-only"
                    />
                  </label>
                  {started ? (
                    <label className={uploadButtonClass}>
                      <Camera aria-hidden="true" className="size-[1.125rem] text-foreground" />
                      {itemPhotoName ? "Change item photo" : "Add item photo"}
                      <input
                        type="file"
                        accept="image/*"
                        disabled={busy}
                        onChange={onItemPhotoChosen}
                        className="sr-only"
                      />
                    </label>
                  ) : null}
                </div>
                <Button
                  type="submit"
                  size="md"
                  disabled={busy || draft.trim() === ""}
                  className="ml-auto h-11 px-5 text-[0.8125rem] disabled:opacity-100"
                >
                  {busy ? (
                    <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
                  ) : started ? (
                    "Send"
                  ) : (
                    "Let\u2019s talk"
                  )}
                </Button>
              </div>
            </form>
          </>
        )}

        {(logoName || itemPhotoName) && !done ? (
          <p className="px-5 pb-3 text-xs text-slate sm:px-6">
            {[
              logoName ? `Logo attached: ${logoName}` : null,
              itemPhotoName ? `Item photo attached: ${itemPhotoName}` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="px-5 pb-4 text-sm text-destructive sm:px-6">
            {error}
          </p>
        ) : null}
      </div>

      {started || askContact ? null : (
        <ul aria-label="Suggested ways to start" className="mt-5 flex flex-wrap justify-center gap-2">
          {starterPrompts.map((prompt) => (
            <li key={prompt.label}>
              <button
                type="button"
                disabled={busy}
                onClick={() => void submit(prompt.message)}
                className="min-h-10 rounded-full border border-line bg-ink px-3.5 text-[0.8125rem] font-medium transition-colors hover:border-line-strong hover:bg-charcoal disabled:opacity-50"
              >
                {prompt.label}
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-5 text-center text-[0.75rem] text-slate">{landing.assurance}</p>
      <p className="mx-auto mt-2 max-w-xl text-center text-[0.6875rem] leading-relaxed text-slate">
        Your messages and any logo or photo you attach are processed by an AI service to prepare your request and
        preview.
      </p>
    </>
  );
}
