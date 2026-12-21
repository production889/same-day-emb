# Finance tab

`/admin/finance`, for the owner and co-owners. Three parts:

- **Profit and cash** from QuickBooks Online: this year's profit and loss by month, the biggest cost
  categories, and bank and card balances. Read only: Same Day OS never writes to QuickBooks.
- **Money owed to us** from Same Day OS invoices: open invoices, which are past their terms, and what Stripe
  recorded as paid in the last 30 days. Invoices billed outside Same Day OS are not counted.
- **To-do and deadlines** (`src/domain/finance-calendar.ts`): weekly categorizing, monthly reconciling,
  California sales tax, corporate estimated tax, 1099-NECs and the corporate return. Ticks are kept in
  `finance_task_done` with who ticked them. The tax dates assume a calendar-year C corporation filing sales
  tax quarterly; change the file if that changes.

## Connecting QuickBooks

1. At developer.intuit.com, make an app with the **Accounting** scope and production keys.
2. Add `<site>/admin/finance/quickbooks/callback` as a redirect URI on the app.
3. Add `QUICKBOOKS_CLIENT_ID` and `QUICKBOOKS_CLIENT_SECRET` to the site's environment.
4. On the Finance tab press **Connect QuickBooks** and allow it in Intuit's window.

Tokens are kept in `quickbooks_connection`, encrypted with a key made from the client secret
(`src/server/quickbooks.ts`). Changing the secret, or **Disconnect**, means connecting again. Optional
overrides for tests: `QUICKBOOKS_BASE_URL`, `QUICKBOOKS_TOKEN_URL`, `QUICKBOOKS_REVOKE_URL`.
