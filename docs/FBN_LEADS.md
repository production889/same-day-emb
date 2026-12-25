# FBN leads

Every morning San Bernardino County emails sales@samedayemb.com its new fictitious business name (FBN)
filings as `FBN Listing.csv`. The Leads tab (`/admin/leads`, owner only) turns them into postcards
mailed through Lob. Nothing is mailed until the owner presses **Approve & send**, unless the owner
turns **Auto-send** on. Businesses are never texted, emailed or called.

| Part | File |
| --- | --- |
| Reading and cleaning the CSV, keyword picks, first names, caps | `src/domain/fbn.ts` |
| Reading the county email from Gmail (read only) | `fetchFbnReports` in `src/server/gmail.ts` |
| AI for names the keywords cannot place | `src/server/ai/fbn-sort.ts` |
| The daily run and sending | `src/server/fbn-leads.ts` |
| Lob (address check, postcards) | `src/server/lob.ts` |
| Tables `fbn_reports`, `fbn_leads`, `fbn_settings` | `src/server/db.ts`, queries in `src/server/fbn-db.ts` |
| Schedule | `vercel.json`: `/api/cron/fbn-leads` at 14:30 UTC (6:30 AM PST, 7:30 AM PDT) |

## How a day goes

1. The run finds county emails from the last 14 days not yet read: From must be exactly
   `ERHelpDesk@arc.sbcounty.gov` and the subject `FBN Listing from San Bernardino County` (any spacing).
2. Rows are combined by File Number; abandonments (`FBNAB`) are left out. A File Number already stored is
   never added again, so running twice adds nothing.
3. Keyword rules pick or skip; unclear names go to OpenAI, which can only answer pick or skip with a short
   reason. If the AI does not answer, the lead stays "Not sorted" for the owner.
4. The owner gets one text (Twilio, `OWNER_ALERT_PHONE`) with the counts and a link.
5. On Approve & send, ticked picked leads of that day are approved and unticked ones skipped, then sent.

## Never mailed twice

- File Number is the table's key.
- Before a postcard is made the lead is claimed with its address key; a unique index allows one claim per
  street address per mode (test or live).
- Each postcard carries the Lob `Idempotency-Key` `sde-fbn-<mode>-<file number>`. Lob keeps keys for 24
  hours, so a send Lob did not confirm is retried only between 10 minutes and 23 hours later; after that
  the lead is marked failed with a note to check the Lob dashboard first.
- Daily cap (default 15) and monthly spend cap (default $150) count claims, not just finished sends. Lob
  does not return a price per postcard, so spend is the owner's "cost of one postcard" setting times
  the count.

## Do not mail

Do not mail blocks a street address, not just one filing, and it is permanent: nothing in the app takes
an address off the list.

- Pressing it puts the lead's address key (street normalized, 5-digit ZIP, as in "Never mailed twice") in
  `fbn_suppressions`. Every filing at that address that was never handed to Lob becomes Do not mail.
- It is offered on mailed leads too, for a business that asks for no more mail. A mailed lead stays
  "Mailed"; the page shows "Address on Do not mail list".
- A later filing at a listed address is stored as Do not mail, whatever the sorting said.
- Each send checks the list twice: when it claims the lead, and again right before Lob is asked for the
  card. Adding a filing, Do not mail and the claim each take a Postgres advisory lock for the address, so
  they never interleave.
- A lead whose earlier send Lob never confirmed is not retried once its address is listed. It becomes
  failed, keeps its claim and says to check the Lob dashboard. If Do not mail is pressed while a card is
  being sent or unconfirmed, the owner is told to check the Lob dashboard and cancel it there.
- Fails closed: if the list cannot be read, a run stores nothing from the report (and reads it again next
  time), and a send stops without creating a card.
- The list has no mode. An opt-out pressed while testing also blocks live mail. The one-card-per-address
  rule stays per mode, so a test card never blocks a live one.

Migration: `fbn_suppressions` is created on the first database connection, like the other tables (no
migration tool). The schema also backfills it, safely on every start: each address with a lead already
marked Do not mail is listed, and that address's leads never handed to Lob are marked Do not mail. Until
FBN leads reach production there is nothing to backfill there.

Limits:
- Matching is on the normalized street and ZIP only. "500 FICTION BLVD" and "500 FICTION BLVD #A" are
  different addresses, so an opt-out at a building does not cover its suites, and the reverse. Spelled-out
  numbers ("FIRST" vs "1ST"), unit words other than Suite, Ste, Unit, Apt and Space (for example "BLDG"),
  and typos are not matched. Lob's address check is not used for the key, because test mode checks nothing.
- At a shared address with no unit (a mailbox store, a home with several businesses), one opt-out blocks
  every business there. That is on purpose: it is the safe side.
- A card Lob already accepted cannot be taken back by the app; the owner must cancel it in Lob if Lob
  still allows that.
- In one browser tab Next.js runs one button at a time, so Do not mail pressed during Approve & send
  waits for the send to finish. Another tab, or the daily run, can overlap; the checks above cover both.

## Settings needed

- Environment: the Gmail connection (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, see
  `docs/INVOICING.md`; `EMAIL_INTAKE_ENABLED` is not needed for leads), `LOB_API_KEY` (start with a
  `test_` key), and `CRON_SECRET` for the schedule.
- On the Leads tab: front and back template IDs (merge variables `{{business_name}}` and
  `{{first_name}}`), the cost of one postcard, and the return address (Lob allows 40 characters per name line).

## Test mode

With a `test_` key Lob renders proofs but never prints or mails, and charges nothing. Lob's address check
gives no verdict in test mode, so undeliverable addresses are only caught with a live key.
