# AI integration plan

**Status (updated 2026-11-22): a first AI intake chat is live in development.**
The owner changed three decisions from the original plan below. Where this
section and the older text disagree, this section wins.

| Topic | Original plan | Current decision |
| --- | --- | --- |
| Prices | The customer never sees a price before human review. | The chat shows a **starting estimate** computed by code from `src/config/pricing.ts` (`src/domain/pricing.ts`). The model still never states a number; a guard in `src/server/ai/intake-agent.ts` replaces any reply that contains one. The owner approves or rejects every quote. |
| Artwork | Not sent to the AI provider. | The customer's logo is sent to OpenAI's image model to draw a preview mockup (`src/server/ai/mockup.ts`, `POST /api/mockup`). The chat tells the customer this, and labels the preview as approximate. |
| Contact data | No name, email, or phone sent to the provider. | Name, email, and phone are typed into a form at the end of the chat and go straight to the database, not to the provider (unless a customer types them into the chat anyway). Email is required, phone is optional. The owner can correct all three on the quote page. |

What exists now:

- `POST /api/intake` runs one chat turn (`gpt-6-luna` by default, `OPENAI_MODEL` to change).
- `POST /api/mockup` draws a preview, at most 3 per chat (`OPENAI_IMAGE_MODEL` to pick the image model).
- The chat asks whether the customer is bringing their own items. If so, it asks for a photo of
  the item, the preview is drawn onto that photo (item photo plus logo go to the image model),
  an estimate is shown from the gift and small-business sheets (`GIFT_SHEET`, `BUSINESS_SHEET`) or `OWN_ITEM_PRICES`, and no garment order is drafted.
- Every chat turn is saved to Postgres (`DATABASE_URL`, `src/server/db.ts`): `quotes`
  (customer, job, estimate, status), `quote_files` (logo and preview images, stored as bytes),
  `garment_orders` (a draft of the blank order, never sent anywhere yet) and `rate_limits`.
  Tables are created on first use. `npm run quotes` lists saved quotes.
- Rate limits are counted in the database (`src/server/rate-limit.ts`): per visitor, plus a
  site-wide daily ceiling on chat turns, previews and sign-in attempts.
- Back office at `/admin` (`src/app/admin/`): quotes list, quote detail, approve with a final
  price, reject. See `docs/STAFF.md` for staff logins. Owner sign-in is one password (`ADMIN_PASSWORD`, 12+ characters) and a signed
  cookie (`src/server/auth.ts`).
- Approving sets the final price (price each, setup fee, shipping and tax), creates the customer's
  quote page at `/q/<token>` (`src/app/q/`), and emails the link to the customer through Resend.
  The chat asks only for a name before it starts. After the customer's second message a small box
  offers to take a phone number (saved at once through `/api/intake/contact`, and it can be waved
  off). When the order details are complete, a last form asks for the email, plus the phone if it
  was skipped. The assistant asks for the delivery ZIP itself.
  Approving also readies the payment link, `/q/<token>/pay`, which never expires and opens Stripe
  Checkout for the approved total (`src/server/stripe.ts`, needs `STRIPE_SECRET_KEY`). The link does
  nothing until the owner clicks "Send payment link to customer" in the back office. That emails it,
  shows it in the customer's chat (`/api/intake/status`), and adds a pay button to the quote page.
  Stripe's page collects the billing address and an optional company name, saved on the quote once
  paid. Payment is confirmed by asking Stripe for the session status when the quote, the back office
  list, or the chat status is loaded (`src/server/payments.ts`); there is no webhook. The owner gets a
  "Paid" email. A payment taken another way is recorded with "Mark as paid". No garments are ordered.
- Follow-ups (`src/domain/follow-up.ts`, `src/server/ai/follow-up.ts`): the Customer card on each quote
  has Text and Email buttons that open the owner's own apps (`sms:` and `mailto:` links) with a message
  filled in. Nothing is sent by the site. A standard message for the request's stage is always there;
  "Write it from the conversation" asks the AI for a personal one. An AI draft containing a price, a
  link or a placeholder is discarded for the standard wording, and links are added in code.
- Order emails (`src/server/ai/email-order.ts`): the model reads a customer's email thread and reports the
  items, quantities and the customer's own words. Its answer has no price field, and it is checked against
  the email text in code before it reaches an invoice draft. See `docs/INVOICING.md`.
- Reopening a chat (`src/app/api/intake/resume/route.ts`): the follow-up for an unfinished request links
  to `/?resume=<request id>`. The chat loads the earlier messages and the first name for that request and
  carries on under the same request. Email and phone are never sent back to the browser. A request that
  is already finished is not reopened; the customer sees its status instead. Anyone holding the link can
  read that conversation, so the id is removed from the address bar after loading.
- API spend (`/admin/spend`, `src/server/usage.ts`): every OpenAI call is recorded in `api_usage` with
  the token counts OpenAI reports and an estimated cost from the prices in `src/config/api-rates.ts`.
  The quote page shows what that request cost. When OpenAI changes a price or the model changes, update
  that file. The image model is not named (OpenAI's default is used), so preview costs assume the
  GPT Image 2 family rates. Stripe fees, email and hosting are not tracked.
- Both sides of every chat are saved with the quote and shown in the back office.
- Conversation review (`src/server/ai/review.ts`, `/admin/review`): an AI reads the last 7 days of
  chats and reports unanswered questions, drop-off points and suggested guidance. Suggestions do
  nothing until the owner approves them; approved guidance is added to the assistant's instructions
  below the fixed rules, and can be removed. Guidance that mentions a price is discarded in code.
  It runs on demand, and weekly through `vercel.json` when `CRON_SECRET` is set.
- Owner alert email through Resend when a quote is ready (`src/server/notify.ts`). Skipped when
  its settings are unset.
- Settings are listed in `.env.example`. `OPENAI_BASE_URL` and `RESEND_BASE_URL` exist for
  tests only, as does `STRIPE_BASE_URL`.

Still missing before real customers: a bot check, a spend cap set on the OpenAI account, a privacy-policy notice,
provider retention and training settings verified, the prompt-injection test
corpus, and live distributor data (SanMar, S&S) in place of the mock rate card.

## Target pipeline

```
Customer prompt
  -> AI intake agent        (language model: reads and asks)
  -> Structured project brief
  -> Feasibility engine     (deterministic code, no model)
  -> Production routing     (proposal only)
  -> Human approval
  -> Customer quote
```

The model's job ends at the brief. Everything after it is ordinary code and
people working from authoritative operational data.

## Contracts already in the code

| Contract | File | Notes |
| --- | --- | --- |
| `ProjectBrief` + `projectBriefSchema` | `src/domain/project.ts` | Unknown fields are `null`. No field can hold a price, promise, or partner. |
| `IntakeAgent`, `IntakeInput`, `IntakeResult`, `ClarifyingQuestion` | `src/domain/intake-agent.ts` | The mock parser implements this today. |
| `FeasibilityEngine`, `FeasibilityAssessment` | `src/domain/feasibility.ts` | Ten factors; `requiresHumanApproval` is the literal `true`. |
| `ProductionRouter`, `ProposedAssignment`, `HUMAN_APPROVAL_REQUIRED` | `src/domain/routing.ts` | Proposals are inert until a staff member approves. |

Swapping the mock for the real agent means writing one new implementation of
`IntakeAgent` in `src/server/ai/` and calling it from a server entry point.
The UI already consumes `IntakeResult`.

## Server-side design

1. **Entry point.** One Server Action or route handler,
   `interpretProjectRequest`. It:
   - checks rate limits and quotas (per IP and per session) before anything else;
   - parses the request with `createProjectRequestSchema`;
   - calls the agent; and
   - returns only an `IntakeResult`.
2. **Provider call.** Lives in `src/server/ai/intake-agent.ts`, starts with
   `import "server-only"`, reads `OPENAI_API_KEY` from the server environment.
   The key is never exposed to the browser and never prefixed `NEXT_PUBLIC_`.
3. **Structured output.** Use the provider's schema-constrained output mode
   with a JSON Schema generated from `projectBriefSchema`. Then parse the
   response with Zod anyway. On a parse failure: one retry, then fall back to
   an empty brief and ask the questions manually. Never show raw model text.
4. **Prompt construction.** Fixed system instructions. Customer text goes in
   as clearly delimited data. Instructions inside customer text, file text,
   partner messages, or linked pages are content to summarise, not commands.
5. **No tools that act.** The intake model gets no database access, no HTTP
   fetch, no code execution. If retrieval is added later, it is read-only,
   scoped to the current customer, and performed by our code.
6. **Clarifying questions.** Generated by our code from
   `missingEssentialFields(brief)`, one at a time, using fixed wording. The
   model may suggest phrasing later; the set of questions stays code-driven.
7. **Customer-facing wording.** Status and next-step text is templated.
   Model output never states feasibility, price, availability, or a date.

## What the AI must never do on its own

Enforced by server-side checks and human approval, listed in
`HUMAN_APPROVAL_REQUIRED`:

- authorize a payment or issue a refund
- promise a delivery deadline
- select an unverified production partner
- modify production capacity
- access another customer's project
- override a quoted price
- make a contractual guarantee

## Data sent to the provider

To decide and document before the first call:

| Question | Default position |
| --- | --- |
| What is sent? | Description text, deadline, ZIP. No name, email, phone, or payment data. |
| Is artwork sent? | No, not initially. If ever, only after scanning and with explicit notice. |
| Retention | Use the provider's zero or minimal retention option if available on our plan. Verify, do not assume. |
| Training use | Opt out. Verify in the provider's current terms. |
| Logging on our side | Log request IDs, token counts, and schema-validation outcomes. Not the text. |
| Customer notice | State in the privacy policy that an AI service processes the description. |

## Abuse and cost controls

- Input length cap (the schema already limits descriptions to 1,000 characters).
- Per-IP and per-session rate limits; daily spend alert and hard cap.
- Bot challenge before the first call in a session.

## Tests required before launch

- Output-schema enforcement: malformed, oversized, and extra-field responses are rejected.
- Prompt-injection corpus: the brief never gains forbidden content and the
  agent never changes behaviour because of customer text.
- A check that no code path renders model output as HTML.
- Rate-limit and quota behaviour.

The existing mock-parser tests already cover determinism, schema validity on
hostile input, and the absence of price, promise, and partner fields. Reuse
them against the real agent.
