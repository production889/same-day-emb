# Staff logins

Each person signs in at `/admin/sign-in` with their own username and password. The owner keeps using
`ADMIN_PASSWORD`, with the username left empty.

| | Owner | Integrator | Front office | Production | Digitizer | Marketing |
| --- | --- | --- | --- | --- | --- | --- |
| Quotes, invoices, customers, texts, blanks | Yes | Yes | Yes | No | No | No |
| API spend, AI cost of a request, conversation review | Yes | No | No | No | No | No |
| Staff logins | Yes | No | No | No | No | No |
| Conversations they are tagged in | Yes | Yes | Yes | Yes, without prices | No | No |
| Today page, confirming jobs, marking checks | Yes | Yes | Yes | No | No | No |
| Production settings | Yes | No | No | No | No | No |
| Production floor: Start and Done | Yes | Yes | Yes | Yes, their own or unassigned jobs, without prices | No | No |
| Digitizing orders | Yes | Yes | Yes | No | Only orders sent to them, without customer, quote or price | No |
| Design library | Yes | Yes | Yes | No | No | No |
| The Big Picture, EOS tools (Scorecard, Rocks, Issues, To-dos, Level 10, V/TO, Accountability Chart) | Yes | Yes | No | No | No | No |
| Marketing videos | Yes | Yes | Yes | No | No | Yes |

- The owner adds people on the **Staff** tab. That gives a private link, shown once, that works once and
  for 7 days. The person chooses their own password there, so nobody else knows it.
- **Reset password** makes a new link. The old password works until the link is used; then every device
  they were signed in on is signed out.
- **Turn off login** signs them out everywhere at once. People are turned off, not deleted.
- Role and login changes take effect on the person's next click, because each request checks the database.
- Texts sent from the back office record who wrote them (`sms_messages.sent_by`).

## Notes and tagging

- Every conversation on the Texts tab has an **internal note** box. Notes are kept in `text_notes`, apart from
  the texts, and are never sent to the customer or shown to the AI.
- `@jenny` in a note (a username, full name or first name only one person has) tags that person. They get a
  card on every back office page, and a sound if they turned it on. Pages check every 10 seconds. A browser
  can slow that to about once a minute for a tab that has been hidden for a while.
- The tagged person is alerted again when the customer texts or someone else adds a note, until they press **Done**.
- **An open tag is what lets production staff open a conversation**, including its pictures, and reply in it.
  Done closes it to them. They can undo their own Done for 7 days. The office can end anyone's tag, which can't
  be undone by that person.
- Production staff never get quote, payment or invoice messages, messages with a link to one, or dollar amounts
  (`src/domain/production-view.ts`). A price written without a dollar sign or the word dollars still shows, and
  so does one inside a picture.

## Rules for new code

Every page, route and action under `src/app/admin` calls its own check (`src/server/auth.ts`), and
`src/domain/staff.test.ts` fails if one doesn't:

- `requireAdmin()` / `isAdmin()`: the office: the owner, the Integrator or the front office. Use this by default.
- `requireOwner()`: the owner only.
- `requireLeadership()`: the owner or the Integrator. For the EOS pages (`docs/EOS.md`).
- `requireStaff()`: anyone who works in the shop, not digitizers or marketing. The page must then limit what production staff see itself.
- `requireDigitizing()`: the office or a digitizer. The page must then limit a digitizer to their own orders.
- `requireMarketing()`: the office or marketing. Nothing about customers, quotes or prices goes on these pages.

Passwords are stored as scrypt hashes, and session and setup tokens as SHA-256 hashes (`src/server/staff-db.ts`).
