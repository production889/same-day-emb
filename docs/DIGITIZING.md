# Digitizing hub

One order per logo that needs a DST, from artwork to approved file. Code: `src/domain/digitizing.ts` and
`src/domain/dst.ts` (rules and the DST reader, unit-tested), `src/server/digitizing-db.ts` (database, checks who
is asking), `src/app/admin/digitizing` (pages). Functional checks: `scripts/functional/digitizing.mjs`.

## Orders

`To send -> At digitizer -> Review -> Approved`, with `Changes asked` between Review and the next version.

- An embroidery job that is waiting on its DST gets an order when the office opens the board. When that is
  follows the production setting "Send logos to digitizing" (once paid, or once approved).
- An order nobody has touched goes away again if the job stops needing it, for example when a DST is attached by hand.
- More orders can be started from the quote (a second logo) or from a customer (no quote).
- Sending needs a digitizer, a width or a height, and at least one artwork file.
- The logo the customer uploaded in the chat is copied to the order. Staff tick any other file, because files on
  a quote can hold prices. An order made from a job is named after the company, or the job number, not a person.
- Each upload is a new version and must hold a readable DST. Versions are never deleted.
- **Approve** copies the newest version's files to the quote (or customer). That is what marks the job's
  "Logo digitized" check. While any order for the quote is still out, the check stays open, so the floor can't
  start on an old file. Approving is refused if a newer version came in since the page was opened.

## Who can do what

The office (owner and front office) can do everything. A **Digitizer** login (Staff tab, needs an email) can open
only orders sent to them, download the artwork, upload versions and write notes. They never see the customer,
the quote, a price, or any other page. Moving or cancelling an order closes it to them at once.

Role checks name the roles that are allowed (`isOfficeRole` in `src/domain/staff.ts`), so a new role starts with
no access. Pages for digitizers use `requireDigitizing()`.

## Emails

Sent through Resend with the settings already used for owner alerts.

- To the digitizer: new order, changes asked, note from the shop, cancelled.
- To `NOTIFY_EMAIL_TO`: design uploaded, note from the digitizer.

If an email fails the change is still saved, and the page says the email didn't go out.

## Design library

Every embroidery file attached to a quote, an invoice or a customer, searchable by customer, email or file name.
Stitches, colors, size and the drawing are read from the DST itself. A DST has no thread colors, so the drawing's
colors only show where the color changes. EMB, PES and other formats are listed without a drawing. A new order
shows DSTs already on file for the same email or company, and one click uses one instead of sending the logo out.

## Limits

- Files are kept in the database. One upload on an order (artwork, or a version) takes up to 10 files, 25 MB each
  and 100 MB in all (`src/domain/artwork-files.ts`). Vercel refuses a request over about 4.5 MB, so the page sends
  each file in 3 MB parts (`[id]/uploads`), and finishing adds all the files or none. Each step checks sign-in, that
  the request came from this site, and that the order is the person's and allows the upload now. A file is checked
  by its name and size before it is sent, and by its first bytes once it is in. Parts of an upload never finished
  are cleared after a day. Without JavaScript the form posts everything at once, so it takes 4 MB in all.
- Artwork may be an iPhone photo (HEIC/HEIF), kept exactly as taken; the picker names HEIC so the phone doesn't
  make a JPEG copy. Most browsers can't show HEIC, so it is listed with a Download button instead of a picture.
  A design version can't hold one, because approving copies the version to the quote.
- Downloads are streamed, so a file's size doesn't matter.
- The floor's Open DST button gives the newest DST on the job. A job with two logos has both in the quote's Files.
- What a digitizer charges is not tracked.
