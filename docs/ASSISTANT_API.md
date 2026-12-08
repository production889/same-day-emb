# Assistant API: MCP server and REST API

Lets the owner's AI assistants (ChatGPT, Claude, or any MCP client) work with customers and invoices in
Same Day OS. Separate from Jr's quote API (`docs/AGENT_API.md`), which uses a fixed key.

- MCP endpoint: `https://samedayembroidery.ai/api/mcp` (Streamable HTTP, stateless, JSON responses)
- REST API: `https://samedayembroidery.ai/api/v1/...`
- Both use the same OAuth access tokens and the same code (`src/server/assistant/service.ts`).

## Rules that always hold

- Invoices are created as **drafts**. Nothing here charges a card, marks an invoice paid or void, or
  deletes anything.
- **Totals and sales tax are worked out by the server** with the back office's own `totals()` and
  `salesTaxCents()` (8.75% of items and setup, less discounts; shipping is not taxed). A total sent by
  a client is dropped (MCP) or refused with 400 (REST).
- Line prices are whatever the owner tells the assistant; each line is marked `priceSource: "assistant"`.
- A draft made from an approved quote keeps the quote's prices: its items and tax can't be changed here.
- **Sending needs the owner's code.** `send_invoice` without a code sends nothing: it texts the owner a
  6-digit code (to `OWNER_ALERT_PHONE`) and shows it on the invoice page in Same Day OS. The code is never
  returned by the API. With the code, the back office's `finalizeInvoice` and `sendInvoice` run and Stripe
  emails the invoice. A code lasts 15 minutes, allows 5 tries, works once, and stops working if the
  invoice changes after it was sent.

## Authentication (OAuth 2.1, as the MCP authorization spec asks)

| | |
|---|---|
| Protected resource metadata (RFC 9728) | `/.well-known/oauth-protected-resource/api/mcp` (also `/api/v1` and the root) |
| Authorization server metadata (RFC 8414) | `/.well-known/oauth-authorization-server` (also `/.well-known/openid-configuration`) |
| Dynamic client registration (RFC 7591) | `POST /oauth/register` |
| Authorization (consent page) | `GET /admin/oauth/authorize` |
| Token | `POST /oauth/token` (`authorization_code`, `refresh_token`) |
| Revocation (RFC 7009) | `POST /oauth/revoke` |

- Authorization code flow with **PKCE S256 only**. Redirect addresses must be https (or http on
  localhost) and match a registered one exactly.
- The consent page needs the owner's Same Day OS password. It names the app and the host it returns to,
  and the owner can untick permissions.
- Access tokens last 1 hour; refresh tokens 30 days and rotate. A refresh token used twice cuts the whole
  connection. Tokens, codes and client secrets are stored only as SHA-256 hashes.
- A 401 carries `WWW-Authenticate: Bearer resource_metadata="..."` so MCP clients find the sign-in.
- **Assistants** tab in Same Day OS: every connection, what it may do, **Disconnect**, and the activity log.

### Scopes

| Scope | Allows |
|---|---|
| `customers:read` | `search_customers` |
| `customers:write` | `create_customer`, and new customers inside `create_invoice_draft` |
| `invoices:read` | `get_invoice`, `list_invoices` |
| `invoices:write` | `create_invoice_draft`, `update_invoice_draft` |
| `invoices:send` | `send_invoice` (still needs the owner's code every time) |

A call outside the granted scopes gets 403 `insufficient_scope` (REST) or a tool error (MCP).

## Tools and endpoints

| MCP tool | REST | Notes |
|---|---|---|
| `search_customers` `{query, limit}` | `GET /api/v1/customers?q=&limit=` | Name, company, email or phone digits |
| `create_customer` `{name, company?, email?, phone?}` | `POST /api/v1/customers` | Same email returns the existing customer (`created: false`) |
| `create_invoice_draft` | `POST /api/v1/invoices` | Needs `idempotency_key` (REST: or `Idempotency-Key` header) |
| `get_invoice` `{invoice_id}` | `GET /api/v1/invoices/{id}` | |
| `list_invoices` `{status?, customer_id?, limit}` | `GET /api/v1/invoices?status=&customer_id=&limit=` | Newest first |
| `update_invoice_draft` | `PATCH /api/v1/invoices/{id}` | Drafts only; `items` replaces every line |
| `send_invoice` `{invoice_id, idempotency_key, approval_code?}` | `POST /api/v1/invoices/{id}/send` | 202 `approval_required`, then 200 `sent` |

`create_invoice_draft` input:

```json
{
  "idempotency_key": "7f0c4c1e-3a4e-4a55-9b3e-6a1f9b0c2d11",
  "customer_id": "…",                       // or "customer": {"name": "…", "email": "…"}
  "items": [
    {"description": "Black Richardson 112 hats, front logo", "style": "Richardson 112", "quantity": 24, "unit_price_cents": 1500},
    {"kind": "setup", "description": "Embroidery setup", "quantity": 1, "unit_price_cents": 5000},
    {"kind": "shipping", "description": "Shipping", "quantity": 1, "unit_price_cents": 1200}
  ],
  "charge_sales_tax": true,
  "fulfillment": "pickup",
  "due_days": 7,
  "deadline": "2026-12-18",
  "decoration": "Embroidery, front",
  "notes": "Customer picks up Friday"
}
```

Every invoice answer has: `id`, `number`, `status`, `source`, `customer`, `items` (with
`line_total_cents`), `totals` (`subtotal_cents`, `discount_cents`, `tax_cents`, `total_cents`,
`total_display`), `ready_to_send`, `problems` (what blocks sending), `admin_url`, and dates.

### Idempotency

`create_invoice_draft` and `send_invoice` (with a code) take an idempotency key, kept for 24 hours per
connection. The same key and request returns the first answer (`replayed: true` on create) and changes
nothing. The same key with a different request is 422 `idempotency_key_reused`; a request still running
is 409. A failed attempt frees the key.

### Errors

```json
{"error": {"code": "invalid_request", "message": "Some fields are missing or not valid.", "details": [{"field": "items", "problem": "…"}]}}
```

Codes: `unauthorized`, `invalid_token` (401); `insufficient_scope`, `wrong_code`, `approval_required`,
`approval_locked`, `forbidden_origin` (403); `not_found` (404); `not_a_draft`, `not_ready`, `no_email`,
`changed_since_approval`, `approved_prices`, `request_in_progress` (409); `idempotency_key_reused`
(422); `rate_limited`, `too_many_codes` (429); `server_error` (500, no internals); `finalize_failed`,
`send_failed` (502); `billing_off` (503). MCP tools return the same body with `isError: true`.

### Limits

120 calls a minute per connection and 20,000 a day in all; 20 client registrations an hour per IP;
60 token requests a minute per IP; 5 send codes per invoice per hour.

## Connecting

### Claude (claude.ai, Desktop, mobile)

1. Customize (or Settings) > Connectors > **Add custom connector**.
2. URL: `https://samedayembroidery.ai/api/mcp`. Leave OAuth client ID and secret empty: Claude registers
   itself.
3. Click **Connect**. Same Day OS asks for your password, then shows "Connect Claude?" with the
   permissions. Click **Allow**.
4. In a chat, turn the connector on from the + menu.

### ChatGPT

Custom MCP servers need developer mode, and write tools need a plan that allows them (Business,
Enterprise, Edu; check OpenAI's current plan rules).

1. Turn on developer mode (Settings > Apps/Connectors > Advanced, or the workspace admin settings).
2. Add a custom MCP server / create an app: URL `https://samedayembroidery.ai/api/mcp`, authentication
   **OAuth**. Leave client ID and secret empty.
3. Sign in to Same Day OS on the page that opens, then **Allow**.

### Any MCP client

Point it at `https://samedayembroidery.ai/api/mcp` with OAuth. It discovers everything from the 401.

## Code

- `src/server/assistant/`: `oauth.ts` (clients, codes, tokens), `authorize.ts` (request checks),
  `service.ts` (the operations), `http.ts` (bearer check, rate limits, errors), `audit.ts`,
  `idempotency.ts`, `metadata.ts`, `scopes.ts`.
- Routes: `src/app/api/mcp/route.ts`, `src/app/api/v1/**`, `src/app/oauth/**`, `src/app/.well-known/**`,
  `src/app/admin/oauth/**`, `src/app/admin/connections/`.
- Tables (in `src/server/db.ts`): `oauth_clients`, `oauth_codes`, `oauth_grants`, `oauth_tokens`,
  `api_audit_log`, `api_idempotency`, `invoice_send_approvals`.
- Tests: `scripts/functional/assistant-api.mjs`.
- No new environment variables. Uses `SITE_URL`, `OWNER_ALERT_PHONE` and Twilio (for the code), and
  Stripe (for sending) as already configured.
