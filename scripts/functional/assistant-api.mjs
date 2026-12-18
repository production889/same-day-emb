/**
 * The assistant API: OAuth (discovery, registration, consent, PKCE, refresh, revocation), the MCP endpoint
 * at /api/mcp and the REST API at /api/v1, against the same stand-ins as the rest of the run.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";

const ADMIN_PASSWORD = "functional-test-password";
const OWNER = "+19095550199";
const REDIRECT = "https://client.example.test/callback";

export async function runAssistantApiChecks({ origin, database, standIns, check }) {
  let cookie = "";
  const one = async (sql, params = []) => (await database.query(sql, params)).rows[0];
  const decode = (value) => value.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const formFields = (html, marker) => {
    const form = html.split("<form").slice(1).map((part) => part.split("</form>")[0]).find((part) => part.includes(marker));
    if (!form) return null;
    const fields = new FormData();
    for (const [tag] of form.matchAll(/<input[^>]*>/g)) {
      const name = tag.match(/\sname="([^"]*)"/)?.[1];
      const type = tag.match(/\stype="([^"]*)"/)?.[1] ?? "text";
      if (!name || ((type === "checkbox" || type === "radio") && !/\schecked/.test(tag))) continue;
      fields.append(decode(name), decode(tag.match(/\svalue="([^"]*)"/)?.[1] ?? ""));
    }
    return fields;
  };
  const page = async (path) => (await fetch(`${origin}${path}`, { headers: { cookie }, redirect: "manual" })).text();
  const postForm = (path, fields) => fetch(`${origin}${path}`, { method: "POST", headers: { cookie, origin }, body: fields, redirect: "manual" });
  const texts = (to) => standIns.texts.filter((text) => text.to === to);

  // --- Discovery ------------------------------------------------------------------------------------
  const anonymous = await fetch(`${origin}/api/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const challenge = anonymous.headers.get("www-authenticate") ?? "";
  check("the MCP endpoint answers 401 with where to sign in", anonymous.status === 401 && challenge.includes(`resource_metadata="${origin}/.well-known/oauth-protected-resource/api/mcp"`), challenge);
  const resourceMeta = await (await fetch(`${origin}/.well-known/oauth-protected-resource/api/mcp`)).json();
  check("the protected resource metadata names this site's authorization server", resourceMeta.resource === `${origin}/api/mcp` && resourceMeta.authorization_servers?.[0] === origin);
  const serverMeta = await (await fetch(`${origin}/.well-known/oauth-authorization-server`)).json();
  check(
    "the authorization server metadata offers registration, PKCE S256 and the scopes",
    serverMeta.registration_endpoint === `${origin}/oauth/register` &&
      serverMeta.authorization_endpoint === `${origin}/admin/oauth/authorize` &&
      JSON.stringify(serverMeta.code_challenge_methods_supported) === '["S256"]' &&
      serverMeta.scopes_supported?.includes("invoices:send"),
  );

  // --- Registration ------------------------------------------------------------------------------------
  const register = async (body) => fetch(`${origin}/oauth/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const badRegister = await register({ redirect_uris: ["http://evil.example.test/cb"], client_name: "Evil" });
  check("a client with a plain-http redirect is refused", badRegister.status === 400);
  const registered = await register({ redirect_uris: [REDIRECT], client_name: "Test Claude", token_endpoint_auth_method: "none" });
  const client = await registered.json();
  check("an assistant can register itself (RFC 7591)", registered.status === 201 && /^sdo_[0-9a-f]{32}$/.test(client.client_id) && client.client_secret === undefined);

  // --- Consent and code -------------------------------------------------------------------------------
  const pkce = () => {
    const verifier = randomBytes(48).toString("base64url");
    return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
  };
  const authorizeUrl = (clientId, challengeValue, scope, extra = {}) =>
    `/admin/oauth/authorize?${new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challengeValue, code_challenge_method: "S256", scope, state: "xyz123", resource: `${origin}/api/mcp`, ...extra })}`;
  const first = pkce();
  const signedOut = await page(authorizeUrl(client.client_id, first.challenge, "customers:read customers:write invoices:read invoices:write invoices:send"));
  check("the consent page asks the owner to sign in first", signedOut.includes("Sign in to connect") && signedOut.includes("Test Claude"));
  const noPkce = await fetch(`${origin}${authorizeUrl(client.client_id, first.challenge, "invoices:read", { code_challenge_method: "plain" })}`, { redirect: "manual" });
  check("a request without PKCE S256 is sent back with an error", (noPkce.headers.get("location") ?? "").startsWith(`${REDIRECT}?error=invalid_request`));

  const signInFields = formFields(signedOut, "password");
  signInFields.set("password", ADMIN_PASSWORD);
  const signedIn = await postForm("/admin/sign-in", signInFields);
  cookie = (signedIn.headers.getSetCookie?.() ?? []).map((value) => value.split(";")[0]).join("; ");
  check("signing in from the consent page returns to it", (signedIn.headers.get("location") ?? "").includes("/admin/oauth/authorize?"));

  /** Allows a client on the consent page with the given scopes ticked, and returns the code. */
  const consent = async (clientId, challengeValue, askScope, keep) => {
    const path = authorizeUrl(clientId, challengeValue, askScope);
    const html = await page(path);
    const fields = formFields(html, "Allow");
    fields.delete("scopes");
    for (const scope of keep) fields.append("scopes", scope);
    fields.set("decision", "allow");
    const response = await postForm(path, fields);
    const hop = response.headers.get("location") ?? "";
    const to = new URL(hop, origin).searchParams.get("to") ?? "";
    return { html, hop, to, code: to ? new URL(to).searchParams.get("code") : null };
  };
  const allScopes = ["customers:read", "customers:write", "invoices:read", "invoices:write", "invoices:send"];
  const consented = await consent(client.client_id, first.challenge, allScopes.join(" "), allScopes);
  check("the consent page shows the app and where it returns to", consented.html.replace(/<!-- -->/g, "").includes("Connect Test Claude?") && consented.html.includes("client.example.test"));
  const returned = new URL(consented.to);
  check(
    "allowing returns the browser to the app with a code, the state and the issuer",
    consented.hop.startsWith("/admin/oauth/complete?") && returned.origin + returned.pathname === REDIRECT && returned.searchParams.get("state") === "xyz123" && returned.searchParams.get("iss") === origin && Boolean(consented.code),
  );
  check("the return page only goes to the app's own address", (await fetch(`${origin}/admin/oauth/complete?client=${client.client_id}&to=${encodeURIComponent("https://evil.example.test/x")}`, { headers: { cookie } })).status === 404);

  // --- Tokens --------------------------------------------------------------------------------------
  const tokenRequest = (fields) => fetch(`${origin}/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
  const wrongVerifier = await tokenRequest({ grant_type: "authorization_code", code: consented.code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: pkce().verifier });
  check("a code with the wrong PKCE verifier is refused, and is spent", wrongVerifier.status === 400 && (await wrongVerifier.json()).error === "invalid_grant");
  const again = await consent(client.client_id, first.challenge, allScopes.join(" "), allScopes);
  const tokenResponse = await tokenRequest({ grant_type: "authorization_code", code: again.code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: first.verifier, resource: `${origin}/api/mcp` });
  const tokens = await tokenResponse.json();
  check("the code and verifier get an access token and a refresh token", tokenResponse.status === 200 && tokens.token_type === "Bearer" && tokens.access_token?.startsWith("sdat_") && tokens.refresh_token?.startsWith("sdrt_") && tokens.scope === allScopes.join(" "));
  const reused = await tokenRequest({ grant_type: "authorization_code", code: again.code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: first.verifier });
  check("a code works only once", reused.status === 400);
  const stored = await one("SELECT count(*)::int AS n FROM oauth_tokens WHERE token_hash = $1", [tokens.access_token]);
  check("tokens are stored only as hashes", stored.n === 0);

  // --- MCP ------------------------------------------------------------------------------------------
  let rpcId = 0;
  const mcp = async (method, params, token = tokens.access_token, headers = {}) => {
    const response = await fetch(`${origin}/api/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}`, "mcp-protocol-version": "2025-06-18", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
    });
    const text = await response.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text };
    }
    return { status: response.status, body, headers: response.headers };
  };
  const call = async (name, args, token) => {
    const response = await mcp("tools/call", { name, arguments: args }, token);
    const resultBody = response.body?.result;
    const parsed = resultBody?.structuredContent ?? (resultBody?.content?.[0]?.text ? JSON.parse(resultBody.content[0].text) : null);
    return { isError: Boolean(resultBody?.isError), data: parsed, raw: response };
  };
  const init = await mcp("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "functional-test", version: "1.0.0" } });
  check("MCP initialize answers with the Same Day OS server", init.status === 200 && init.body?.result?.serverInfo?.name === "same-day-os" && init.body.result.instructions?.includes("drafts"), JSON.stringify(init.body).slice(0, 300));
  const listed = await mcp("tools/list", {});
  const toolNames = (listed.body?.result?.tools ?? []).map((tool) => tool.name).sort();
  check(
    "MCP lists the seven tools",
    JSON.stringify(toolNames) === JSON.stringify(["create_customer", "create_invoice_draft", "get_invoice", "list_invoices", "search_customers", "send_invoice", "update_invoice_draft"]),
    JSON.stringify(toolNames),
  );
  check("MCP requests from another website are refused", (await mcp("tools/list", {}, tokens.access_token, { origin: "https://evil.example.test" })).status === 403);

  const madeCustomer = await call("create_customer", { name: "Ava Assistant", company: "Ava's Tacos", email: "Ava@Example.test", phone: "909 555 0144" });
  check("create_customer adds a customer", !madeCustomer.isError && madeCustomer.data.created === true && madeCustomer.data.customer.email === "ava@example.test", JSON.stringify(madeCustomer.data));
  const sameCustomer = await call("create_customer", { name: "Ava A.", email: "ava@example.test" });
  check("create_customer with a known email returns that customer, not a duplicate", sameCustomer.data.created === false && sameCustomer.data.customer.id === madeCustomer.data.customer.id);
  const found = await call("search_customers", { query: "tacos" });
  check("search_customers finds by company", found.data.customers.some((customer) => customer.id === madeCustomer.data.customer.id));
  const byPhone = await call("search_customers", { query: "555-0144" });
  check("search_customers finds by phone digits", byPhone.data.customers.some((customer) => customer.id === madeCustomer.data.customer.id));

  const draftKey = randomUUID();
  const draftInput = {
    idempotency_key: draftKey,
    customer_id: madeCustomer.data.customer.id,
    items: [
      { description: "Black Richardson 112 hats, front logo", style: "Richardson 112", quantity: 24, unit_price_cents: 1500 },
      { kind: "setup", description: "Embroidery setup", quantity: 1, unit_price_cents: 5000 },
      { kind: "shipping", description: "Shipping", quantity: 1, unit_price_cents: 1200 },
    ],
    charge_sales_tax: true,
    fulfillment: "pickup",
    due_days: 7,
    deadline: "2026-12-18",
  };
  // A total sent by the client is never used: MCP drops unknown fields, and REST refuses them (below).
  const withTotal = await call("create_invoice_draft", { ...draftInput, customer_id: undefined, customer: { name: "Total Test" }, idempotency_key: randomUUID(), total_cents: 100, totals: { total_cents: 100 } });
  check("a client-sent total is ignored; the server works it out", !withTotal.isError && withTotal.data.invoice.totals.total_cents === 45788, JSON.stringify(withTotal.data).slice(0, 200));
  const draft = await call("create_invoice_draft", draftInput);
  const invoice = draft.data?.invoice;
  check(
    "create_invoice_draft makes a draft with server-calculated totals and 8.75% tax on items and setup only",
    !draft.isError && invoice.status === "draft" && invoice.source === "assistant" && invoice.totals.subtotal_cents === 42200 && invoice.totals.tax_cents === 3588 && invoice.totals.total_cents === 45788 && invoice.totals.total_display === "$457.88",
    JSON.stringify(invoice?.totals ?? draft.data),
  );
  check(
    "the answer has the invoice id, number, customer, status, totals and admin URL",
    /^[0-9a-f-]{36}$/.test(invoice.id) && Boolean(invoice.number) && invoice.customer?.name === "Ava Assistant" && invoice.admin_url === `${origin}/admin/invoices/${invoice.id}` && invoice.ready_to_send === true,
  );
  const draftRow = await one("SELECT status, stripe_invoice_id, items FROM invoices WHERE id = $1", [invoice.id]);
  check("the draft is saved in Same Day OS and nothing is sent to Stripe", draftRow.status === "draft" && draftRow.stripe_invoice_id === null && draftRow.items[0].priceSource === "assistant");
  const replay = await call("create_invoice_draft", draftInput);
  check("retrying with the same idempotency key returns the same draft and makes no second one", replay.data.invoice.id === invoice.id && replay.data.replayed === true);
  const reusedKey = await call("create_invoice_draft", { ...draftInput, due_days: 14 });
  check("the same key with a different request is refused", reusedKey.isError && reusedKey.data.error.code === "idempotency_key_reused");
  check("only one assistant draft exists for that request", (await one("SELECT count(*)::int AS n FROM invoices WHERE source = 'assistant' AND customer_id = $1", [madeCustomer.data.customer.id])).n === 1);

  const got = await call("get_invoice", { invoice_id: invoice.id });
  check("get_invoice reads it back", got.data.invoice.id === invoice.id && got.data.invoice.items.length === 3 && got.data.invoice.items[0].line_total_cents === 36000);
  const drafts = await call("list_invoices", { status: "draft", customer_id: madeCustomer.data.customer.id });
  check("list_invoices filters by status and customer", drafts.data.invoices.length === 1 && drafts.data.invoices[0].id === invoice.id);
  const updated = await call("update_invoice_draft", { invoice_id: invoice.id, items: [{ description: "Black Richardson 112 hats, front logo", style: "Richardson 112", quantity: 30, unit_price_cents: 1500 }], charge_sales_tax: false });
  check("update_invoice_draft recalculates totals on the server", updated.data.invoice.totals.total_cents === 45000 && updated.data.invoice.totals.tax_cents === 0 && updated.data.invoice.sales_tax === "none");
  const paidInvoice = await one("SELECT id FROM invoices WHERE status = 'paid' LIMIT 1");
  if (paidInvoice) {
    const notDraft = await call("update_invoice_draft", { invoice_id: paidInvoice.id, notes: "change" });
    check("a finalized invoice can't be changed", notDraft.isError && notDraft.data.error.code === "not_a_draft");
  }
  const missing = await call("get_invoice", { invoice_id: randomUUID() });
  check("an unknown invoice is a clear not found", missing.isError && missing.data.error.code === "not_found");

  // --- Sending needs the owner's code -----------------------------------------------------------------
  const sendsBefore = standIns.counts.invoiceSends;
  const ownerTextsBefore = texts(OWNER).length;
  const sendKey = randomUUID();
  const asked = await call("send_invoice", { invoice_id: invoice.id, idempotency_key: sendKey });
  const codeText = texts(OWNER).slice(ownerTextsBefore).find((text) => text.body.includes("wants to send invoice"));
  const code = codeText?.body.match(/code (\d{6})/)?.[1];
  check(
    "send_invoice without a code sends nothing and texts the owner a code",
    asked.data.status === "approval_required" && Boolean(code) && standIns.counts.invoiceSends === sendsBefore && (await one("SELECT status FROM invoices WHERE id = $1", [invoice.id])).status === "draft",
    JSON.stringify(asked.data).slice(0, 200),
  );
  check("the code is never in the API's answer", !JSON.stringify(asked.raw.body).includes(code));
  check("the owner also sees the code on the invoice page", (await page(`/admin/invoices/${invoice.id}`)).includes(code));
  const wrong = await call("send_invoice", { invoice_id: invoice.id, idempotency_key: sendKey, approval_code: code === "000000" ? "111111" : "000000" });
  check("a wrong code is refused and nothing is sent", wrong.isError && wrong.data.error.code === "wrong_code" && standIns.counts.invoiceSends === sendsBefore);
  await call("update_invoice_draft", { invoice_id: invoice.id, due_days: 14 });
  const stale = await call("send_invoice", { invoice_id: invoice.id, idempotency_key: sendKey, approval_code: code });
  check("a code doesn't cover changes made after it was sent", stale.isError && stale.data.error.code === "changed_since_approval" && standIns.counts.invoiceSends === sendsBefore);
  const textsBeforeSecond = texts(OWNER).length;
  await call("send_invoice", { invoice_id: invoice.id, idempotency_key: sendKey });
  const secondCode = texts(OWNER).slice(textsBeforeSecond).find((text) => text.body.includes("wants to send invoice"))?.body.match(/code (\d{6})/)?.[1];
  const sent = await call("send_invoice", { invoice_id: invoice.id, idempotency_key: sendKey, approval_code: secondCode });
  const sentRow = await one("SELECT status, sent_at, stripe_invoice_id FROM invoices WHERE id = $1", [invoice.id]);
  check(
    "with the owner's code, the invoice is finalized and Stripe emails it once",
    !sent.isError && sent.data.status === "sent" && sentRow.status === "open" && sentRow.sent_at !== null && standIns.counts.invoiceSends === sendsBefore + 1,
    JSON.stringify(sent.data).slice(0, 300),
  );
  const resent = await call("send_invoice", { invoice_id: invoice.id, idempotency_key: sendKey, approval_code: secondCode });
  check("retrying the send with the same key sends nothing more", resent.data.status === "sent" && standIns.counts.invoiceSends === sendsBefore + 1);
  const later = await call("send_invoice", { invoice_id: invoice.id, idempotency_key: randomUUID() });
  check("a sent invoice is reported as already sent", later.data.status === "already_sent" && standIns.counts.invoiceSends === sendsBefore + 1);

  // --- REST -------------------------------------------------------------------------------------------
  const rest = (method, path, body, token = tokens.access_token, headers = {}) =>
    fetch(`${origin}/api/v1${path}`, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  check("the REST API needs a token", (await fetch(`${origin}/api/v1/invoices`)).status === 401);
  const restGet = await rest("GET", `/invoices/${invoice.id}`);
  check("GET /api/v1/invoices/{id} reads an invoice", restGet.status === 200 && (await restGet.json()).invoice.status === "open");
  const restKey = randomUUID();
  const restBody = { customer: { name: "Rest Customer", email: "rest@example.test" }, items: [{ description: "White tees", quantity: 10, unit_price_cents: 900 }], charge_sales_tax: true };
  const restCreate = await rest("POST", "/invoices", restBody, undefined, { "idempotency-key": restKey });
  const restInvoice = (await restCreate.json()).invoice;
  const restAgain = await rest("POST", "/invoices", restBody, undefined, { "idempotency-key": restKey });
  check(
    "POST /api/v1/invoices makes a draft once per Idempotency-Key",
    restCreate.status === 201 && restAgain.status === 200 && (await restAgain.json()).invoice.id === restInvoice.id && restInvoice.totals.tax_cents === 788 && restInvoice.totals.total_cents === 9788,
  );
  const restBad = await rest("POST", "/invoices", { items: [] }, undefined, { "idempotency-key": randomUUID() });
  const restBadBody = await restBad.json();
  check("invalid input gets a 400 with what's wrong", restBad.status === 400 && restBadBody.error.code === "invalid_request" && Array.isArray(restBadBody.error.details));
  const restTotal = await rest("POST", "/invoices", { ...restBody, total_cents: 1 }, undefined, { "idempotency-key": randomUUID() });
  check("the REST API refuses a client-sent total", restTotal.status === 400);
  const restPatch = await rest("PATCH", `/invoices/${restInvoice.id}`, { fulfillment: "shipping", due_days: 30 });
  check("PATCH /api/v1/invoices/{id} updates a draft", restPatch.status === 200 && (await restPatch.json()).invoice.due_days === 30);
  const restSend = await rest("POST", `/invoices/${restInvoice.id}/send`, {}, undefined, { "idempotency-key": randomUUID() });
  check("POST /api/v1/invoices/{id}/send without a code answers 202 and sends nothing", restSend.status === 202 && (await restSend.json()).status === "approval_required");
  check("GET /api/v1/customers searches", (await (await rest("GET", "/customers?q=rest")).json()).customers.some((customer) => customer.email === "rest@example.test"));

  // --- Scopes ------------------------------------------------------------------------------------------
  const readOnlyVerifier = pkce();
  const readOnly = await consent(client.client_id, readOnlyVerifier.challenge, allScopes.join(" "), ["invoices:read"]);
  const readTokens = await (await tokenRequest({ grant_type: "authorization_code", code: readOnly.code, redirect_uri: REDIRECT, client_id: client.client_id, code_verifier: readOnlyVerifier.verifier })).json();
  check("the owner can untick permissions on the consent page", readTokens.scope === "invoices:read");
  const denied = await call("create_invoice_draft", { ...draftInput, idempotency_key: randomUUID() }, readTokens.access_token);
  check("a tool outside the granted permissions is refused", denied.isError && denied.data.error.code === "insufficient_scope");
  const restDenied = await rest("POST", "/customers", { name: "Nope" }, readTokens.access_token);
  check("the REST API refuses it with 403 insufficient_scope", restDenied.status === 403 && (restDenied.headers.get("www-authenticate") ?? "").includes('error="insufficient_scope"'));
  check("read permission still reads", !(await call("list_invoices", {}, readTokens.access_token)).isError);

  // --- Refresh, reuse detection and revocation ----------------------------------------------------------
  const refreshed = await (await tokenRequest({ grant_type: "refresh_token", refresh_token: readTokens.refresh_token, client_id: client.client_id })).json();
  check("a refresh token gets new tokens", refreshed.access_token?.startsWith("sdat_") && refreshed.refresh_token !== readTokens.refresh_token);
  const replayedRefresh = await tokenRequest({ grant_type: "refresh_token", refresh_token: readTokens.refresh_token, client_id: client.client_id });
  check("a refresh token used twice is refused and the connection is cut", replayedRefresh.status === 400 && (await rest("GET", "/invoices", undefined, refreshed.access_token)).status === 401);
  const assistantsPage = (await page("/admin/connections")).replace(/<!-- -->/g, "");
  check("the Assistants page lists the connection and its activity", assistantsPage.includes("Test Claude") && assistantsPage.includes("create invoice draft") && assistantsPage.includes("send invoice"));
  const grant = await one("SELECT g.id FROM oauth_grants g JOIN oauth_tokens t ON t.grant_id = g.id WHERE t.token_hash = encode(sha256($1::bytea), 'hex')", [tokens.access_token]);
  const disconnect = formFields(assistantsPage, `value="${grant?.id}"`);
  if (disconnect) await postForm("/admin/connections", disconnect);
  check("Disconnect on the Assistants page stops the token at once", grant !== undefined && (await rest("GET", "/invoices")).status === 401);
  const logged = await one("SELECT count(*)::int AS n FROM api_audit_log WHERE action = 'send_invoice'");
  check("every call is in the audit log", logged.n >= 5);
}
