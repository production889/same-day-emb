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

## Settings needed

- Environment: the Gmail connection (`GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN`, see
  `docs/INVOICING.md`; `EMAIL_INTAKE_ENABLED` is not needed for leads), `LOB_API_KEY` (start with a
  `test_` key), and `CRON_SECRET` for the schedule.
- On the Leads tab: front and back template IDs (merge variables `{{business_name}}` and
  `{{first_name}}`), the cost of one postcard, and the return address (Lob allows 40 characters per name line).

## Test mode

With a `test_` key Lob renders proofs but never prints or mails, and charges nothing. Lob's address check
gives no verdict in test mode, so undeliverable addresses are only caught with a live key.
