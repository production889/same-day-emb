# Invoicing

Staff make invoices in the back office (`/admin/invoices`). Stripe makes the real invoice and takes the
payment. Order emails can become invoice drafts by themselves. Nothing reaches a customer without a
person finalizing it. Typing `@invoice` in a text reply makes a draft from the conversation.

## What exists

| Part | Where |
| --- | --- |
| Rules: totals, what blocks finalizing, folding in a follow-up email, checking a reading against the email | `src/domain/invoice.ts` (unit tested) |
| Storage: customers, invoices, source emails, handled Stripe events | `src/server/invoice-db.ts`, tables in `src/server/db.ts` |
| Stripe Invoicing calls and webhook signature check | `src/server/stripe-invoices.ts` |
| Finalize, send, void, status from Stripe | `src/server/invoicing.ts` |
| Stripe webhook | `src/app/api/stripe/webhook/route.ts` |
| Email reader (OpenAI), Gmail fetcher, intake | `src/server/ai/email-order.ts`, `src/server/gmail.ts`, `src/server/email-intake.ts` |
| `@invoice`: finding it and checking the reading, the reader (OpenAI), the draft | `src/domain/text-invoice.ts` (unit tested), `src/server/ai/text-order.ts`, `src/server/text-invoice.ts` |
| Scheduled mailbox check | `src/app/api/cron/email-intake/route.ts` |
| Pages and actions | `src/app/admin/invoices/` |

## The three steps

1. **Save draft.** Stored in our database only. Stripe is not called.
2. **Finalize and get payment link.** Creates the Stripe customer, a draft Stripe invoice
   (`collection_method=send_invoice`, `auto_advance=false`), its lines, then finalizes it and stores
   `hosted_invoice_url`. Nothing is emailed. The invoice can no longer be edited.
3. **Customer's copy.** A finalized invoice opens on the invoice itself, laid out like the Invoice Fly
   invoices the owner uses (`src/components/invoice/invoice-document-view.tsx`), made from the invoice's
   own lines and totals (`src/domain/invoice-document.ts`). **Download PDF** gives the same invoice as a
   PDF made by this site (`src/server/invoice-pdf.ts`, at `/admin/invoices/<id>/pdf`), with a Pay now
   button to Stripe while it is unpaid. **Customer's link** (`/i/<token>`) opens that invoice and its PDF
   for the customer without signing in; the token is 64 random hex characters, made the first time a
   finished invoice is opened, and drafts never get one. **Copy link** copies it, and **Text the invoice
   link** texts it. **Stripe's invoice PDF** still opens Stripe's own PDF (`invoice_pdf`).
   **Email invoice to customer** sends an unpaid invoice through Stripe
   (`/v1/invoices/:id/send`), with its pay button. For a paid invoice, **Email a copy to customer** sends
   our own note through Resend with the link to Stripe's page for it, where the customer can download the
   invoice and receipt; Stripe's own invoice email is meant for collecting payment. An address typed
   there is saved to the customer, here and in Stripe.
   The screen is laid out like Invoice Fly's: the invoice fills the page (zoom and full screen), and a
   bar along the bottom holds the total, the status, **Send invoice** (link, email, text), **Edit**
   (Invoice Details), **Unpaid** (record a payment) and **More** (PDF, print, slips, void).
   **Invoice Details** sets a custom headline and a PO number (`headline`, `po_number`), printed on the
   invoice only and never sent to Stripe.
   **Edit** on a finalized, unpaid invoice opens a **revision** in the full editor: a draft copy
   (`revises_id` = the original) of its customer, lines, tax, notes and details. Stripe can't change a
   finalized invoice's lines, so nothing changes for the customer while the revision is a draft, and the
   original stays payable. **Finalize revision** first asks Stripe about the original: if the customer
   already paid it, the revision stops (`original-paid`) and nothing is voided. Otherwise the original is
   voided in Stripe, a new Stripe invoice is made from the revision (new Stripe number and pay page,
   `metadata[sde_revises_invoice_id]`), and the customer's link (`public_token`) moves to it, so
   `/i/<token>` opens the revised invoice. The original is kept as Void, "Replaced by" the revision.
   Voiding comes first so the customer never has two payable invoices for one order. Deleting a revision
   draft leaves the original as it was. A paid invoice can't be revised: Edit then only changes the
   headline and PO number; a wrong amount is refunded or charged in Stripe.
   **Trash can** (each row of the Invoices list, after the browser asks to confirm): a draft is deleted
   for good. A finalized invoice can't be deleted in Stripe, so ours is hidden (`deleted_at`) and kept:
   an unpaid one is voided in Stripe first, so the customer can no longer pay it; a paid or void one is
   only hidden, and its payment stays recorded here and in Stripe. Hidden invoices leave the list, the
   month totals and the Paid tab, and are listed under **Deleted invoices**, where Restore puts one back.
   **Customize** (`/admin/invoices/customize`) sets how every invoice looks, the page and the PDF alike:
   the logo (PNG or JPEG up to 1 MB, checked by its bytes, served at `/invoice-logo`) and its size, the
   color (solid or gradient), the business details printed at the top, the terms and conditions printed
   at the end, the font size and the line spacing. It is one row in `invoice_settings`
   (`src/domain/invoice-look.ts`, `src/server/invoice-settings.ts`). It changes no amount. Because the
   color can be any color and the CSP allows no style attributes, the sheet gets it as CSS variables
   from a `<style>` element with the page's nonce.
4. **Payment** (the button under the total, for money taken outside Stripe: cash in person, Zelle,
   tap to pay, Clover, a check). Staff type the amount, pick how it came in, add a note if they like
   and tick that they have the money. The amount starts at what is left; less is a deposit.
   - The whole balance: Stripe is asked to mark the invoice paid outside Stripe
     (`/v1/invoices/:id/pay` with `paid_out_of_band=true`).
   - Part of it (a deposit): Stripe is told of a payment made outside Stripe
     (`/v1/payment_records/report_payment`) and it is attached to the invoice
     (`/v1/invoices/:id/attach_payment`). Stripe then asks the customer's link for only what is left.
     These two calls send `Stripe-Version: 2026-09-30.endive`.
   No charge is made either way. Stripe holds the amounts: the invoice keeps what Stripe says was
   paid (`amount_paid_cents`, also while it is open) and turns Paid only when Stripe reports it paid.
   A deposit's payment record names the Stripe invoice's own customer (`customer_details[customer]`):
   Stripe attaches a payment only when both name the same customer.
   **One payment, one Stripe record.** The form carries a key made when it is shown. The payment is
   written to `invoice_payment_operations` under that key before Stripe hears of it, so a double click,
   two requests at once, a lost answer and a retry all settle that same payment:
   - Before reporting a deposit, the site looks in Stripe for a record carrying the key in its
     `sde_payment` metadata, so a report whose answer was lost is not made again, even after Stripe's
     24-hour idempotency keys run out.
   - Before and after attaching, it asks Stripe (`/v1/invoice_payments`) whether the record is on the
     invoice already. Each attach try uses a fresh idempotency key, because Stripe keeps a refusal
     under its key for 24 hours.
   - One request at a time works on a payment (a 3-minute lease in `claimed_until`); a second waits
     up to 25 seconds for it.
   - A payment Stripe hasn't confirmed stays unfinished. After a reload the Payment box shows it with
     **Finish recording** (the same key) and hides the new-payment form; a new payment on that invoice
     is refused until it is finished or **set aside**. Setting aside checks Stripe first and finishes
     it instead if Stripe has it; otherwise any record already made stays in Stripe, unattached, and
     its id stays on the row.
   Each recorded payment (amount, method, note, Stripe record) is kept in `invoice_payments`, and the
   methods go into `paid_note` for the receipt. An amount over what is left is refused.

Finalizing is blocked, with the reason shown, until: there is a customer name; every line has a price;
every line read from an email has a style confirmed by staff; pickup or shipping, tax treatment and
payment due date are chosen; and an email draft has been marked reviewed.

**Order slip** (`/admin/invoices/<id>/slip`): a printable slip for the bag. Shop name, text line,
order number and date; customer; pickup or shipping; needed by; each item with quantity and style;
decoration; notes; paid or not. No prices. The site header and footer are left off printouts.

## Rules the code enforces

- A price is never guessed. A missing price is stored as "not set", not zero. Prices come from staff, or
  are copied from an approved quote. `src/config/pricing.ts` (the estimate rate card) is not used for
  invoices. There are no owner-approved pricing rules for invoices yet.
- An invoice made from an approved quote copies the approved lines to the cent and locks them. Its total
  must equal the quote's approved total or no invoice is made. One live invoice per quote.
- Sales tax on a draft is worked out at the owner's rate (`SALES_TAX_RATE` in `src/config/pricing.ts`)
  on the items and setup fee, less any discount; shipping is not taxed. Staff untick it for a tax-exempt
  customer. It becomes its own line. Stripe Tax is not used. (Owner's decision, 2026-12-28.)
- Staff no longer pick a due date: a draft is due the day after it is finalized. Staff mark it "Paid in
  full" or "Deposit"; that is a label and does not change the amount charged.
- Only Stripe marks an invoice paid or void. Recording a cash payment asks Stripe to do it. The webhook checks Stripe's signature, records each event
  id once, and then reads the invoice's state from Stripe itself. Opening an unpaid invoice (or the
  list) also asks Stripe. An email that says "I paid" is attached to the invoice and changes nothing.
- When an invoice made from a quote is paid, the quote is marked paid too, so the quote's own payment
  link stops working.
- Duplicates are stopped by the database: one draft per Create invoice click (the page supplies the id),
  one invoice per quote, one draft per email thread, each email handled once, each Stripe event handled
  once. Finalizing takes a two-minute claim on the invoice, and every Stripe write that creates
  something carries an idempotency key.
- Email text and attachment names are customer data. The reader is told so, its answer has no field for
  a price, a style or an action, and `checkReading` drops any quantity, deadline or pickup/shipping
  choice that is not in the email text. Attachments are not downloaded or opened; only their file names
  are kept.

## Email intake

Each new message is read with the earlier messages on its thread. An order, repeat order, change or
quote request creates one draft for the thread, marked Needs review, or updates that draft. A later
message updates quantities and adds new lines; it never removes a line and never touches a price or
style staff entered. After the invoice is finalized, later messages are attached and flagged, and the
invoice is not changed. A pickup or payment note on a thread with no draft is recorded and makes no
draft. A quote request cannot be finalized until staff tick "the customer has placed this order".

The intake reads mail that arrived after its first run. Older mail is never read.

## Drafts from a text conversation (`@invoice`)

The owner or front office types `@invoice` anywhere in a reply or a new text. It is taken out, the rest is
texted to the customer, and a draft opens, marked Needs review. `@invoice` by itself texts nothing.

- The reader sees the newest texts and the internal notes. It doesn't see pictures.
- **Prices** are filled in only when the amount is in a text a person at the shop wrote (Reply, New text) or
  in an internal note. Amounts from the customer, the AI, the owner's assistant or a standard message are
  dropped, and so is one that isn't written as money (`$12`, `12.50`, `12 each`). The line stays, unpriced.
- A quantity nobody wrote becomes 0, which blocks finalizing. Style, deadline, name and email must be in the
  conversation word for word. Sales tax and the payment due date are always left for staff.
- The customer is the one the number belongs to (`docs/TEXTING.md`), or a new one. When several customers
  share the number, staff pick one.
- One draft at a time per number: `@invoice` again opens the unfinished one unchanged. To have the
  conversation read again, delete the draft first.
- Production staff can't use it: their message isn't sent, and they are told why.
- It needs `OPENAI_API_KEY`, which is already set.

## Turning it on (owner steps)

Nothing below is set. All of it is environment variables in Vercel, Production only.

**Billing**

1. `INVOICING_ENABLED=true`. Without it, drafts work and finalizing is refused.
2. `STRIPE_SECRET_KEY` is already set. Use a test-mode key (`sk_test_…`) first if you want a trial run
   with no real money; the invoice page then says "Stripe is in test mode".
3. In Stripe: Developers, Webhooks, add an endpoint at `https://<site address>/api/stripe/webhook`,
   payload "Snapshot", events `invoice.paid`, `invoice.voided`, `invoice.marked_uncollectible`,
   `invoice.finalized`. Copy its signing secret into `STRIPE_WEBHOOK_SECRET`. A test-mode endpoint and a
   live endpoint have different secrets. Until this is set, paid status still updates whenever the
   invoice or the list is opened.
4. In Stripe: check Settings, Invoices (branding, footer, which payment methods are offered on invoices).

**Email intake**

1. In Google Cloud, create an OAuth client for a project with the Gmail API enabled, and grant it the
   `https://www.googleapis.com/auth/gmail.readonly` scope while signed in as sales@samedayemb.com. Keep
   the refresh token.
2. Set `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`.
3. Optional: `GMAIL_INTAKE_LABEL` (default `INBOX`; a label such as `Orders` keeps other mail out) and
   `GMAIL_INTAKE_ADDRESS` (default `sales@samedayemb.com`; the shop's own replies are skipped).
4. `EMAIL_INTAKE_ENABLED=true`. `OPENAI_API_KEY` is already set and is what reads the emails.
5. To check the mailbox on a schedule, set `CRON_SECRET` and add
   `{ "path": "/api/cron/email-intake", "schedule": "…" }` to `vercel.json`. It is not scheduled now.
   Staff can always press "Check email now" on the Invoices page.

## What has not been run for real

- Stripe: every call was run against the local stand-in in `scripts/functional/stand-ins.mjs`, written
  from Stripe's documentation (read 2026-12-04). No request has gone to Stripe, in test mode or live.
- Gmail: the fetcher has only read the stand-in mailbox. It has not connected to a real mailbox.
- The `@invoice` reader: the stand-in plays the model. The real model has not read a conversation.
- The email reader: the stand-in plays the model. Real emails have not been read by the real model.

## Not built

Refunds and credit notes, taking a deposit through Stripe's own payment page, Stripe Tax, saved pricing rules, copying a
price from an earlier quote with one click, an alert to the owner when a non-quote invoice is paid,
and downloading email attachments.
