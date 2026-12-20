# Line-item order state, pricing and handoff

Status: **domain code and tests only. Nothing here is wired into the chat, the text line, the admin
pages or the database yet.** The live site behaves exactly as before. Automatic final prices are off
(`AUTO_FINAL_PRICING_ENABLED = false` in `src/config/order-rules.ts`).

## How the brief maps to the code today

| Brief | What exists now | Gap this branch addresses |
|---|---|---|
| Line items | The chat fills one flat brief (`src/domain/project.ts`): one product, quantity, color, method, placement. `quotes.line_items` exists only for quotes the owner's assistant creates through the API (`src/domain/quote-lines.ts`). Texts keep a list of items for mockups only (`MockupItem`). | `src/domain/order-state.ts`: line items with supply source, category, exact style, color, quantity, sizes, method, placements. |
| Source and status of each value | None. The model rewrites every field on every turn; `sizeBreakdown` is free text. | Each value keeps source (customer, staff, assistant, default, legacy), the customer's words, and status (proposed, confirmed, unknown, corrected). A default never overwrites what was said and can't be confirmed. |
| Corrections | Each turn overwrites all columns. The garment draft order copies the rate card's suggested style for every shop-supplied quote (`src/server/db.ts`, `saveQuote`). | Changes are whole events: all or nothing, duplicate deliveries ignored, a change against an older revision refused. A pricing revision makes old estimates and previews stale. |
| Conflicts and repeat questions | The prompt asks the model not to re-ask. | `findConflicts` (sizes vs quantity), `openQuestions` / `mayAsk` from the accumulated state, ZIP only for shipping, `readyForQuote` needs a customer-confirmed summary of the current revision. |
| Pricing | `estimateQuote` prices one category at one rate; `needsPersonPrice` turns off the estimate for any mixed order. | `src/domain/order-pricing.ts`: price per line, setup shown apart, tax estimated, delivery never shown as $0, assumptions and review reasons listed, rules version and revision stored. `compareScenarios` for embroidery vs DTF, we-supply vs bring-your-own, and quantities. |
| Deadlines | One `requestedDate`; "before Dec 25" and "by Dec 25" both become 2026-12-25. | `src/domain/deadline-terms.ts`: the words as said, kind, inclusive/exclusive boundary, latest acceptable date, preferred vs hard, backup date, time zone, what to clarify. `checkTiming` says "unconfirmed" until the owner sets a production calendar. |
| Artwork and proofs | `artworkAttached` / `itemPhotoAttached` / `mockupShown` booleans; the picture reader guesses logo vs item. | `src/domain/order-assets.ts`: asset roles linked to an item and placement, stored-or-not; proof states draft, sent (only with a delivery id), changes-requested, revised, approved. A preview can't be approved. No approval request while changes are open. |
| Staff view and follow-up | The admin quote page reads the flat columns; the follow-up drafter writes its own text (`src/server/ai/follow-up.ts`). | `src/domain/order-handoff.ts`: staff view and follow-up text written from the same state. |

## Regression tests (synthetic data only)

`src/domain/order-state.test.ts`, `order-pricing.test.ts`, `deadline-terms.test.ts`, `order-assets.test.ts`
cover the brief's cases: the hoodie/sweatpant correction to eight pieces with a stale preview; polos and
hats embroidered with long sleeves printed, priced per line; 14 shop polos plus 4 customer shirts; New
Era and crewneck kept against defaults; "before" vs "by", ASAP, time zones, a preferred date with a
backup; comparisons with a staff handoff where no rule exists; tiers, setup, tax, delivery, rush and
staleness; a rejected proof; garment photos vs logos; duplicate events, late corrections and concurrent
changes. No test sends a message, touches a database or calls a service.

These are tests of the new code. They do not reproduce the problems in the live chat, because the live
chat does not use this code yet. Stage 1b below is where the live behaviour gets tested.

## Questions for the owner

Until answered, each stays an assumption in `src/config/order-rules.ts` and every estimate that relies on
it says so.

1. **Rate card.** The tiers in `src/config/pricing.ts` came from competitor pricing; the hoodie row and
   the rush percentages are placeholders. Which rows are your real prices?
2. **Setup fee on mixed orders.** Is the $50 once per order, once per design, or once per embroidered line?
3. **Quantity tiers on mixed orders.** Does 12 polos plus 12 hats reach the 24+ tier, or is each line priced
   at 12+?
4. **Styles.** Which other styles (New Era, Comfort Colors 1717, YP Classics 6606, crewnecks, long sleeves)
   get rate-card rows, and at what price?
5. **Shipping.** How is shipping priced? Until then it is always "staff add shipping", never $0.
6. **Production calendar.** Lead days for embroidery and DTF, daily cutoff hour, days for blanks to arrive,
   shipping days, and how often you will confirm them. Weekends and holidays: closed which days?
7. **Stock and size charts.** Is S&S (already used for product pictures) the source for stock and size
   charts, and how fresh must it be?
8. **Automatic final prices.** Which jobs, if any, may get a final price without you? (Today: none.
   `AGENTS.md` requires a person to approve every quote; that would need your decision and a rule change.)
9. **Proofs.** Who sends production proofs, and what counts as approval (a reply, a button)?
10. **Escalation.** Who gets the review reasons, and how fast?

## Rollout (each step a separate pull request)

1. **1b – shadow state.** Store `order_state JSONB` on `quotes` (an `ADD COLUMN IF NOT EXISTS` in
   `src/server/db.ts`; old rows read through `fromLegacyQuote`). Ask the model for change events instead
   of a full brief, apply them with `applyChange`, and keep writing the old columns from the state so
   the admin pages keep working. Covered by `npm run test:functional` with the stand-in OpenAI.
2. **Shadow pricing.** Compute `priceOrder` next to `estimateQuote` and store it with the quote, without
   showing it. Add a column on the admin quote page for staff only. Compare against the prices the owner
   approves.
3. **Show line ranges.** Once the owner has answered questions 1 to 4 and the shadow numbers match,
   text customers line-by-line starting prices and comparisons (still "our team confirms the final price").
4. **Deadlines and timing.** Store `DeadlineTerms`; show its meaning on the admin page; once the owner
   sets the calendar, say "unconfirmed" or offer the feasible date as a staff-confirmed answer.
5. **Assets and proofs.** Give uploads and texted pictures a role and item; track proofs; stop approval
   questions while changes are open.
6. **Measure.** Time to first useful price, time to handoff, corrections per quote, quote vs approved
   price, customer reply rate. Review exceptions with staff before widening anything.
