<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Rules for every agent working in this repository

These apply to builders and reviewers alike, human or AI. `CLAUDE.md` imports this file.

### Hard limits

- Work on a branch. Automated agents never push to `main` and never merge. In a live session with the
  owner, merge only when the owner says "merge" for that branch. A push to `main` deploys to the live
  site within about a minute.
- Never add, print, or change secrets, environment variables, or hosting settings. If a task needs one,
  stop and say which.
- Never run a chat, a quote, or an email against the live site. Vercel preview builds have no database
  or service settings (checked 2026-11-28: `DATABASE_URL` is not set there), so the chat does not work on
  a preview; previews are for looking at pages only. If the owner ever adds settings to previews, treat
  them like the live site unless they point at a separate test database.
- Functional tests run only through `npm run test:functional`. It needs `TEST_DATABASE_URL` pointing at
  a Postgres on this machine whose name contains "test", starts its own stand-ins for OpenAI, Resend,
  Stripe and Gmail, and gives the site an environment built from scratch. If the configuration is missing it stops.
  Do not add a fallback, and do not point a test at `DATABASE_URL`.
- The AI never states a price to a customer. Prices come from `src/config/pricing.ts` and the owner's approval.
- A person approves every quote before a customer can pay.
- The owner's assistant has an API (`docs/AGENT_API.md`). It may price a quote that is waiting for the
  owner; that price only fills in the approval form. It must never be able to approve, reject or send a
  quote, change a price the owner approved, release a payment link, or delete anything.
- The owner's AI assistants (ChatGPT, Claude) connect by OAuth to `/api/mcp` and `/api/v1`
  (`docs/ASSISTANT_API.md`). They may create and edit draft invoices with prices the owner gives them;
  totals and tax are always computed on the server. They must never be able to finalize or send an invoice
  without the owner's one-time code, charge a card, mark an invoice paid or void, delete anything, or change
  the prices on a draft made from an approved quote.
- A person finalizes every invoice. The email intake only drafts. No code path may set an invoice price
  that staff or an approved quote did not supply, and only Stripe marks an invoice paid or void
  (see `docs/INVOICING.md`).

### Code rules

- Read the Next.js note at the top of this file before writing code.
- The site has a strict Content Security Policy (`src/proxy.ts`): no inline `style` attributes, no
  third-party scripts, and fonts and images are served from this site only. `next/image` sets an inline
  style, so use a plain `img`.
- Leave `src/server/`, `src/app/api/`, `src/app/admin/`, `src/app/q/`, and `src/domain/` alone unless the
  task says otherwise.
- Landing page styles stay scoped to `.landing` (see `docs/LANDING.md`).
- Do not invent assets, copy, phone numbers, or design values. List what is missing instead.

### Before you say a task is done

Run `npm run check` (type check, lint, unit tests, production build). All four must pass. If the change
touches the chat, quotes, email or payment, also run `npm run test:functional`. Say what you tested, what
you did not test, and what is a stand-in.

### Automatic corrections

The reviewer may send a pull request back to the builder at most twice. After that the pull request gets
the `needs-owner-review` label and both agents stop until the owner removes it. Do not remove that label
or the `agent-correction-` labels yourself.

### Commits

Plain-language subject line, a short body saying why, one topic per commit.
