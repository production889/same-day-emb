# Staff logins

Each person signs in at `/admin/sign-in` with their own username and password. The owner keeps using
`ADMIN_PASSWORD`, with the username left empty.

| | Owner | Front office | Production |
| --- | --- | --- | --- |
| Quotes, invoices, customers, texts, blanks | Yes | Yes | No |
| API spend, AI cost of a request, conversation review | Yes | No | No |
| Staff logins | Yes | No | No |
| For you (`/admin/inbox`) | Yes | Yes | Yes |

- The owner adds people on the **Staff** tab. That gives a private link, shown once, that works once and
  for 7 days. The person chooses their own password there, so nobody else knows it.
- **Reset password** makes a new link. The old password works until the link is used; then every device
  they were signed in on is signed out.
- **Turn off login** signs them out everywhere at once. People are turned off, not deleted.
- Role and login changes take effect on the person's next click, because each request checks the database.
- Texts sent from the back office record who wrote them (`sms_messages.sent_by`).

## Rules for new code

Every page, route and action under `src/app/admin` calls its own check (`src/server/auth.ts`), and
`src/domain/staff.test.ts` fails if one doesn't:

- `requireAdmin()` / `isAdmin()`: the owner or the front office. Use this by default.
- `requireOwner()`: the owner only.
- `requireStaff()`: anyone with a login. The page must then limit what production staff see itself.

Passwords are stored as scrypt hashes, and session and setup tokens as SHA-256 hashes (`src/server/staff-db.ts`).
