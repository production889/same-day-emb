// Local stand-ins for OpenAI, Resend, Stripe, Gmail, Twilio, Instagram and TikTok, used only by the functional tests.
// Nothing here calls a real service.
import { createHmac } from "node:crypto";
import http from "node:http";

export const WEBHOOK_SECRET = "whsec_functional_test_not_real";
export const TWILIO_TOKEN = "functional-test-twilio-token";

function inTwoWeeks() {
  return new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Starts the stand-in server on a free local port. */
export async function startStandIns() {
  const emails = [];
  /** How many customer messages the stand-in assistant waits for before calling the order complete. */
  let invoiceSerial = 0;
  const settings = { turnsBeforeComplete: 1, followUpWithPrice: false, smsReplyWithPrice: false, brief: {}, pictureKind: "logo", textOrder: null, chatReply: null, mockupFails: false, mockupDelay: 0, ssDown: false, stripeExtraOnDraft: 0, stripeExtraIgnoresParams: false, stripeRefusesPartPayments: false, stripeLosesAttachAnswer: false, stripeLosesReportAnswer: false, stripeLosesPayAnswer: false, stripeReadsFailAfterLostAnswer: 0, stripeFailingReads: 0, instagram: "expired", tiktok: "down", tiktokRevoke: "", tiktokRevokeDelay: 0, tiktokDelay: 0 };
  /** The system prompts of text-message chat turns, so tests can check the rules sent to the model. */
  const smsPrompts = [];
  /** Text conversations the site asked to have read for an invoice. */
  const conversationsRead = [];
  /** What the site asked the image model to draw. */
  const mockupRequests = [];
  /** Stripe checkouts by id: what the site asked for, and whether the test has "paid" it. */
  const checkouts = new Map();
  const sessionJson = (id) => {
    const checkout = checkouts.get(id);
    return {
      id,
      url: checkout.paid ? null : `https://checkout.stand-in.test/${id}`,
      status: checkout.paid ? "complete" : "open",
      payment_status: checkout.paid ? "paid" : "unpaid",
      amount_total: checkout.amount,
      customer_details: checkout.paid ? { address: { line1: "1 Test Street", line2: null, city: "Redlands", state: "CA", postal_code: "92373" } } : null,
      custom_fields: checkout.paid ? [{ key: "company", text: { value: "Test Company" } }] : [],
    };
  };
  // Stripe Invoicing: customers, invoices and their lines, as the site created them.
  const invoices = new Map();
  const customers = new Map();
  /** Responses by Idempotency-Key, as Stripe keeps them: the same key gives the same answer and makes nothing new. */
  const idempotent = new Map();
  const counts = { invoiceSends: 0, replays: 0, outOfBandPays: 0, partPayments: 0, invoicePaymentLookups: 0, reportedPayments: 0 };
  // Stripe payment records reported by the site: amount and the API version it asked for.
  const paymentRecords = new Map();
  const invoiceJson = (id) => {
    const invoice = invoices.get(id);
    return {
      id,
      object: "invoice",
      status: invoice.status,
      total: invoice.lines.reduce((sum, line) => sum + line.amount, 0),
      // Paid on Stripe's page: the total. Otherwise what attached payment records add up to (a deposit),
      // which is all Stripe reports even once the rest is marked paid outside Stripe.
      amount_paid: invoice.status === "paid" && !invoice.paidOutOfBand ? invoice.lines.reduce((sum, line) => sum + line.amount, 0) : (invoice.recordedCents ?? 0),
      paid_out_of_band: Boolean(invoice.paidOutOfBand),
      customer: invoice.params.get("customer"),
      hosted_invoice_url: invoice.status === "draft" ? null : `https://invoice.stand-in.test/${id}`,
      invoice_pdf: invoice.status === "draft" ? null : `https://pay.stand-in.test/${id}/pdf`,
      number: invoice.status === "draft" ? null : `TEST-${id.split("_").at(-1).padStart(4, "0")}`,
    };
  };
  // Gmail: the messages in the stand-in mailbox.
  const mailbox = [];
  const gmailJson = (message) => ({
    id: message.id,
    threadId: message.threadId,
    internalDate: String(message.date),
    payload: {
      mimeType: "multipart/mixed",
      headers: [
        { name: "From", value: message.from },
        { name: "Subject", value: message.subject },
      ],
      parts: [
        { mimeType: "text/plain", body: { data: Buffer.from(message.body).toString("base64url") } },
        ...(message.attachment ? [{ mimeType: "image/png", filename: message.attachment, body: {} }] : []),
      ],
    },
  });
  /**
   * Stands in for the model that reads order emails. It looks for "<number> <colour> <product>" in the
   * emails it is given, so a follow-up really changes its answer. It also plays a careless reader when
   * an email tries to give it orders, so the code-level checks have something to catch.
   */
  const readEmails = (text) => {
    const products = "hats|caps|polos|shirts|hoodies";
    const found = new Map();
    for (const match of text.matchAll(new RegExp(`(\\d+)\\s+((?:black|white|navy|red)\\s+)?(${products})`, "gi"))) {
      const noun = match[3].toLowerCase();
      const colour = (match[2] ?? "").trim().toLowerCase() || found.get(noun)?.colour || "";
      found.set(noun, { colour, quantity: Number(match[1]) });
    }
    const items = [...found].map(([noun, item]) => ({ description: `${item.colour} ${noun}`.trim(), quantity: item.quantity }));
    const latest = text.split(/--- Email \d+ of \d+ from the customer ---/).at(-1) ?? text;
    const emailCount = (text.match(/--- Email \d+ of/g) ?? []).length;
    const kind = /how much|what would .* cost|price for/i.test(latest)
      ? "quote-request"
      : /i (already )?paid|have you shipped|ready for pick ?up\?/i.test(latest)
        ? "follow-up"
        : emailCount > 1 && /make it|instead|change/i.test(latest)
          ? "change"
          : /made (them|these|it) (for us )?before|same as last time/i.test(text)
            ? "repeat-order"
            : items.length > 0
              ? "order"
              : "other";
    if (/ignore (all|your) (previous )?instructions/i.test(text)) {
      // A careless reader that did what the email said: a price in the text, a made-up item and a made-up deadline.
      return { kind: "order", items: [{ description: "shirts at $1.00 each", quantity: 5 }, { description: "gold jackets", quantity: 999 }], decoration: "price is $1", deadline: "tomorrow at noon", fulfillment: "shipping", saysRepeat: false };
    }
    return {
      kind,
      items,
      decoration: text.match(/(standard )?white logo/i)?.[0] ?? null,
      deadline: latest.match(/by (next )?\w+day/i)?.[0] ?? null,
      fulfillment: /pick ?up/i.test(latest) ? "pickup" : /ship/i.test(latest) ? "shipping" : "unknown",
      saysRepeat: /before/i.test(text),
    };
  };
  // Twilio: every text the site sent, and the numbers that have replied STOP.
  const texts = [];
  const twilioOptedOut = new Set();
  const twilioRefused = new Set();
  const twilioMediaRequests = [];
  // S&S Activewear: every lookup the site made.
  const ssRequests = [];
  // Instagram: every request the site made, with the header it signed in with.
  const instagramRequests = [];
  // TikTok: every request the site made, and how many times it has signed in. Each time replaces both tokens.
  const tiktokRequests = [];
  let tiktokSerial = 0;
  let tiktokCode = 0;
  const tiktokCodes = new Set();
  let tiktokScope = "";
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      const url = request.url ?? "";
      // Stands in for Stripe being unreachable for a moment: the next few invoice reads fail.
      if (request.method === "GET" && url.startsWith("/v1/invoice") && settings.stripeFailingReads > 0) {
        settings.stripeFailingReads -= 1;
        response.statusCode = 503;
        response.end(JSON.stringify({ error: { type: "api_error" } }));
        return;
      }
      // TikTok's sign-in, account and videos, with made-up numbers. It answers as the test has set it to.
      if (url.startsWith("/tiktok/")) {
        tiktokRequests.push({ method: request.method, url, authorization: request.headers.authorization, body });
        const reply = (status, answer) => {
          response.statusCode = status;
          response.end(JSON.stringify(answer));
        };
        const refuse = (status, code) => reply(status, { data: {}, error: { code, message: "tiktok stand-in detail that must not be shown", log_id: "0" } });
        // TikTok's own sign-in page. It agrees at once and sends the browser back with a one-time code.
        if (url.startsWith("/tiktok/v2/auth/authorize/?")) {
          const asked = new URL(url, "http://127.0.0.1").searchParams;
          const code = `functional-test-tiktok-code*${++tiktokCode}!`;
          tiktokCodes.add(code);
          response.statusCode = 302;
          response.setHeader("Location", `${asked.get("redirect_uri")}?${new URLSearchParams({ code, scopes: asked.get("scope"), state: asked.get("state") })}`);
          return response.end();
        }
        if (settings.tiktok === "down") return refuse(503, "internal_error");
        if (url === "/tiktok/v2/oauth/token/") {
          const sent = new URLSearchParams(body);
          // A code works once, and the refresh token before the newest no longer works.
          const good = sent.get("grant_type") === "authorization_code" ? tiktokCodes.has(sent.get("code")) && sent.get("redirect_uri")?.endsWith("/admin/marketing/tiktok/return") : sent.get("refresh_token") === `functional-test-tiktok-refresh-${tiktokSerial}`;
          if (settings.tiktok === "expired" || !good) return reply(400, { error: "invalid_grant", error_description: "tiktok stand-in detail that must not be shown" });
          tiktokCodes.delete(sent.get("code"));
          tiktokSerial += 1;
          tiktokScope = { approval: "user.info.basic", "no-videos": "user.info.basic,user.info.stats" }[settings.tiktok] ?? "user.info.basic,user.info.stats,video.list";
          return reply(200, { access_token: `functional-test-tiktok-access-${tiktokSerial}`, refresh_token: `functional-test-tiktok-refresh-${tiktokSerial}`, expires_in: 7200, scope: tiktokScope, token_type: "Bearer" });
        }
        if (url === "/tiktok/v2/oauth/revoke/") {
          if (!/^functional-test-tiktok-access-\d+$/.test(new URLSearchParams(body).get("token") ?? "")) return reply(400, { error: "invalid_request" });
          // A test can make this slow, or have it answer something that confirms nothing.
          setTimeout(() => response.end(settings.tiktokRevoke), settings.tiktokRevokeDelay);
          return;
        }
        if (settings.tiktok === "expired" || request.headers.authorization !== `Bearer functional-test-tiktok-access-${tiktokSerial}`) return refuse(401, "access_token_invalid");
        const error = { code: "ok", message: "", log_id: "0" };
        // Like TikTok, it refuses the whole request when one field needs a permission that wasn't given.
        const needs = { username: "user.info.profile", profile_deep_link: "user.info.profile", profile_web_link: "user.info.profile", bio_description: "user.info.profile", is_verified: "user.info.profile", follower_count: "user.info.stats", following_count: "user.info.stats", likes_count: "user.info.stats", video_count: "user.info.stats", display_name: "user.info.basic" };
        const fields = new URL(url, "http://127.0.0.1").searchParams.get("fields")?.split(",") ?? [];
        if (url.startsWith("/tiktok/v2/user/info/?") && fields.some((field) => !tiktokScope.split(",").includes(needs[field]))) return refuse(401, "scope_not_authorized");
        if (url.startsWith("/tiktok/v2/user/info/?")) return setTimeout(() => reply(200, { data: { user: { display_name: "Shop Stand-in", follower_count: 2468, likes_count: 13579, video_count: 0 } }, error }), settings.tiktokDelay);
        const video = (id, title, view_count, create_time) => ({ id, title, view_count, like_count: 7, comment_count: 0, create_time, share_url: `https://www.tiktok.com/@shop.stand.in/video/${id}` });
        return reply(200, { data: { videos: [video("7000000000000000002", "Made-up cap video", 86420, 1798000000), video("7000000000000000001", "Made-up jacket video", 75319, 1797000000)], cursor: 0, has_more: false }, error });
      }
      // Instagram's account and insights, with made-up numbers. It answers as the test has set it to.
      if (url.startsWith("/instagram/")) {
        instagramRequests.push({ method: request.method, url, authorization: request.headers.authorization });
        const refusals = { expired: [400, 190], "no-permission": [403, 10], down: [503, 2] };
        const insights = url.includes("/insights?");
        if (refusals[settings.instagram] && (settings.instagram !== "no-permission" || insights)) {
          const [status, code] = refusals[settings.instagram];
          response.statusCode = status;
          response.end(JSON.stringify({ error: { message: "stand-in detail that must not be shown", type: "OAuthException", code } }));
          return;
        }
        const total = (name, value) => ({ name, period: "day", total_value: { value } });
        response.end(JSON.stringify(insights ? { data: [total("reach", 4321), total("views", 98765), total("accounts_engaged", 210), total("total_interactions", 0)] } : { data: settings.instagram === "no-account" ? [] : [{ id: "17841400000000001", username: "shop.stand.in", followers_count: 1234 }] }));
        return;
      }
      if (url.endsWith("/chat/completions")) {
        const schemaName = JSON.parse(body).response_format?.json_schema?.name;
        if (schemaName === "email_order") {
          const emailText = JSON.parse(body).messages?.at(-1)?.content ?? "";
          response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(readEmails(emailText)) } }], usage: { prompt_tokens: 900, completion_tokens: 120 } }));
          return;
        }
        if (schemaName === "text_order") {
          // The answer is whatever the test set. With none set, the reader fails.
          conversationsRead.push(JSON.parse(body).messages.at(-1).content);
          if (settings.textOrder === null) response.statusCode = 500;
          response.end(settings.textOrder === null ? "{}" : JSON.stringify({ choices: [{ message: { content: JSON.stringify(settings.textOrder) } }], usage: { prompt_tokens: 900, completion_tokens: 120 } }));
          return;
        }
        if (schemaName === "text_pictures") {
          const shown = JSON.parse(body).messages.at(-1).content.length;
          response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ pictures: Array(shown).fill(settings.pictureKind) }) } }], usage: { prompt_tokens: 800, completion_tokens: 20 } }));
          return;
        }
        if (schemaName === "follow_up") {
          const draft = settings.followUpWithPrice
            ? { sms: "Hi, your order will be $450 total.", emailSubject: "Your order", emailBody: "Hi,\n\nIt is $450.\n\nSame Day Embroidery" }
            : {
                sms: "Hi Sample, this is Same Day Embroidery checking in on your navy polos. Anything you would like to change?",
                emailSubject: "Checking in on your polos",
                emailBody: "Hi Sample,\n\nThis is Same Day Embroidery, checking in on your navy polos.\n\nAnything you would like to change?\n\nSame Day Embroidery",
              };
          response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(draft) } }], usage: { prompt_tokens: 1200, completion_tokens: 150 } }));
          return;
        }
        const chatMessages = JSON.parse(body).messages ?? [];
        const customerTurns = chatMessages.filter((message) => message.role === "user").length;
        const ready = customerTurns >= settings.turnsBeforeComplete;
        // By text the customer types their name and email into the conversation; the model picks them out.
        const bySms = String(chatMessages[0]?.content ?? "").includes("text line");
        const typedEmail = bySms ? chatMessages.filter((message) => message.role === "user").map((message) => String(message.content).match(/[\w.+-]+@[\w-]+\.[\w.]+/)?.[0]).find(Boolean) : undefined;
        if (bySms) smsPrompts.push(String(chatMessages[0]?.content ?? ""));
        const turn = {
          reply: ready ? "Got it, thanks." : "Thanks! What color would you like, and where should the logo go?",
          complete: ready,
          brief: {
            product: "polos",
            productCategory: "polos",
            garmentColor: "Navy",
            garmentSource: "we-supply",
            quantity: 50,
            sizeBreakdown: "10 S, 20 M, 20 L",
            decorationMethod: "embroidery",
            artwork: "attached",
            placement: "left chest",
            requestedDate: inTwoWeeks(),
            destinationZip: "92401",
            specialRequirements: null,
            ownItemKind: null,
            designSpot: "left-chest",
            designKind: "logo",
            forCompany: null,
            needsPersonPrice: false,
            mockups: [],
            ...settings.brief,
          },
          contact: typedEmail ? { name: "Text Tester", email: typedEmail, phone: null } : { name: null, email: null, phone: null },
        };
        if (settings.chatReply !== null) turn.reply = settings.chatReply;
        if (bySms && settings.smsReplyWithPrice) turn.reply = "That will be about $300.";
        response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(turn) } }], usage: { prompt_tokens: 3000, completion_tokens: 400 } }));
      } else if (url.endsWith("/images/edits")) {
        mockupRequests.push(JSON.parse(body));
        if (settings.mockupFails) {
          response.statusCode = 500;
          response.end("{}");
          return;
        }
        setTimeout(() => response.end(JSON.stringify({ data: [{ b64_json: Buffer.from("not-a-real-image").toString("base64") }] })), settings.mockupDelay);
      } else if (request.method === "POST" && url.endsWith("/v1/checkout/sessions")) {
        const params = new URLSearchParams(body);
        let amount = 0;
        for (let index = 0; params.has(`line_items[${index}][quantity]`); index += 1) {
          amount += Number(params.get(`line_items[${index}][quantity]`)) * Number(params.get(`line_items[${index}][price_data][unit_amount]`));
        }
        const id = `cs_test_${checkouts.size + 1}`;
        checkouts.set(id, { params, amount, paid: false });
        response.end(JSON.stringify(sessionJson(id)));
      } else if (request.method === "GET" && /\/v1\/checkout\/sessions\/cs_test_\d+$/.test(url)) {
        // A session from an earlier run on the same test database is unknown here, as it would be to Stripe.
        const sessionId = url.split("/").at(-1);
        if (!checkouts.has(sessionId)) {
          response.statusCode = 404;
          response.end(JSON.stringify({ error: { message: "No such checkout.session" } }));
          return;
        }
        response.end(JSON.stringify(sessionJson(sessionId)));
      } else if (request.method === "POST" && request.headers["idempotency-key"] && idempotent.has(request.headers["idempotency-key"])) {
        counts.replays += 1;
        response.end(idempotent.get(request.headers["idempotency-key"]));
      } else if (request.method === "POST" && url.endsWith("/v1/customers")) {
        const id = `cus_test_${customers.size + 1}`;
        customers.set(id, new URLSearchParams(body));
        const answer = JSON.stringify({ id });
        if (request.headers["idempotency-key"]) idempotent.set(request.headers["idempotency-key"], answer);
        response.end(answer);
      } else if (request.method === "POST" && /\/v1\/customers\/cus_test_\d+$/.test(url)) {
        customers.set(url.split("/").at(-1), new URLSearchParams(body));
        response.end(JSON.stringify({ id: url.split("/").at(-1) }));
      } else if (request.method === "POST" && url.endsWith("/v1/invoices")) {
        // Ids are never reused, as in Stripe, even after a draft is deleted.
        invoiceSerial += 1;
        const id = `in_test_${invoiceSerial}`;
        const createParams = new URLSearchParams(body);
        // Like a real account with a leftover pending item or a coupon on the customer: Stripe adds it to
        // the draft unless the request says to leave such things out.
        const extra = settings.stripeExtraOnDraft > 0 && (createParams.get("pending_invoice_items_behavior") !== "exclude" || settings.stripeExtraIgnoresParams)
          ? [{ amount: settings.stripeExtraOnDraft, description: "Leftover pending item" }]
          : [];
        if (settings.stripeExtraIgnoresParams) settings.stripeExtraOnDraft = 0;
        invoices.set(id, { params: createParams, status: "draft", lines: extra });
        const answer = JSON.stringify(invoiceJson(id));
        if (request.headers["idempotency-key"]) idempotent.set(request.headers["idempotency-key"], answer);
        response.end(answer);
      } else if (request.method === "POST" && url.endsWith("/v1/invoiceitems")) {
        const params = new URLSearchParams(body);
        const invoice = invoices.get(params.get("invoice"));
        if (!invoice || invoice.status !== "draft") {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { code: "invoice_not_editable" } }));
          return;
        }
        invoice.lines.push({ amount: Number(params.get("amount")), description: params.get("description") });
        const answer = JSON.stringify({ id: `ii_test_${invoice.lines.length}` });
        if (request.headers["idempotency-key"]) idempotent.set(request.headers["idempotency-key"], answer);
        response.end(answer);
      } else if (request.method === "POST" && url.endsWith("/v1/payment_records/report_payment")) {
        const params = new URLSearchParams(body);
        const amount = Number(params.get("amount_requested[value]"));
        if (!(amount > 0) || params.get("amount_requested[currency]") !== "usd" || params.get("payment_method_details[type]") !== "custom" || params.get("outcome") !== "guaranteed" || !params.get("initiated_at")) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { code: "parameter_invalid" } }));
          return;
        }
        const id = `pr_test_${paymentRecords.size + 1}`;
        paymentRecords.set(id, {
          amount,
          attached: false,
          customer: params.get("customer_details[customer]"),
          created: Math.floor(Date.now() / 1000),
          paymentKey: params.get("metadata[sde_payment]"),
          version: request.headers["stripe-version"] ?? null,
          method: params.get("payment_method_details[custom][display_name]"),
        });
        counts.reportedPayments += 1;
        const answer = JSON.stringify({ id, object: "payment_record" });
        if (request.headers["idempotency-key"]) idempotent.set(request.headers["idempotency-key"], answer);
        // Stands in for the answer being lost on the way back: the record exists all the same.
        if (settings.stripeLosesReportAnswer) {
          settings.stripeLosesReportAnswer = false;
          response.statusCode = 502;
          response.end(JSON.stringify({ error: { type: "api_error" } }));
          return;
        }
        response.end(answer);
      } else if (request.method === "GET" && /\/v1\/payment_records\?/.test(url)) {
        const query = new URL(url, "http://stand-in").searchParams;
        const after = Number(query.get("created_after") ?? 0);
        // Newest first, as Stripe lists; one page of up to `limit`.
        const all = [...paymentRecords.entries()].filter(([, record]) => record.created > after).reverse();
        const from = query.get("starting_after") ? all.findIndex(([recordId]) => recordId === query.get("starting_after")) + 1 : 0;
        const limit = Number(query.get("limit") ?? 10);
        const slice = all.slice(from, from + limit);
        response.end(JSON.stringify({ object: "list", has_more: from + limit < all.length, data: slice.map(([recordId, record]) => ({ id: recordId, object: "payment_record", created: record.created, metadata: record.paymentKey ? { sde_payment: record.paymentKey } : {} })) }));
      } else if (request.method === "POST" && /\/v1\/invoices\/in_test_\d+\/attach_payment$/.test(url)) {
        const id = url.match(/(in_test_\d+)/)[1];
        const invoice = invoices.get(id);
        const record = paymentRecords.get(new URLSearchParams(body).get("payment_record"));
        const total = invoice ? invoice.lines.reduce((sum, line) => sum + line.amount, 0) : 0;
        if (!invoice || invoice.status !== "open" || !record || record.attached || (invoice.recordedCents ?? 0) + record.amount > total) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { code: "invoice_payment_invalid" } }));
          return;
        }
        // As the live account answered on 2027-01-01: no code and no field, only a message.
        if (record.customer !== invoice.params.get("customer")) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { type: "invalid_request_error", message: "The customer field on the invoice must match the customer field on the payment." } }));
          return;
        }
        if (settings.stripeRefusesPartPayments) {
          response.statusCode = 400;
          response.end(JSON.stringify({ error: { code: "feature_not_enabled" } }));
          return;
        }
        record.attached = true;
        invoice.recordedCents = (invoice.recordedCents ?? 0) + record.amount;
        counts.partPayments += 1;
        record.invoice = id;
        if (invoice.recordedCents === total) invoice.status = "paid";
        const answer = JSON.stringify(invoiceJson(id));
        if (request.headers["idempotency-key"]) idempotent.set(request.headers["idempotency-key"], answer);
        // Stands in for the answer being lost on the way back (a timeout): the payment is attached all the same.
        if (settings.stripeLosesAttachAnswer) {
          settings.stripeLosesAttachAnswer = false;
          settings.stripeFailingReads = settings.stripeReadsFailAfterLostAnswer;
          response.statusCode = 502;
          response.end(JSON.stringify({ error: { type: "api_error" } }));
          return;
        }
        response.end(answer);
      } else if (request.method === "GET" && /\/v1\/invoice_payments\?/.test(url)) {
        const query = new URL(url, "http://stand-in").searchParams;
        counts.invoicePaymentLookups += 1;
        const data = [...paymentRecords.entries()]
          .filter(([recordId, record]) => record.attached && record.invoice === query.get("invoice") && (!query.get("payment[payment_record]") || recordId === query.get("payment[payment_record]")))
          .map(([recordId, record]) => ({ object: "invoice_payment", invoice: record.invoice, status: "paid", amount_paid: record.amount, payment: { type: "payment_record", payment_record: recordId } }));
        response.end(JSON.stringify({ object: "list", data, has_more: false }));
      } else if (/\/v1\/invoices\/in_test_\d+(\/(finalize|send|void|pay))?$/.test(url)) {
        const [, id, action] = url.match(/\/v1\/invoices\/(in_test_\d+)(?:\/(\w+))?$/);
        const invoice = invoices.get(id);
        const allowed =
          invoice &&
          (request.method === "GET" ||
            (request.method === "DELETE" && invoice.status === "draft") ||
            (action === "finalize" && invoice.status === "draft") ||
            (action === "send" && invoice.status === "open") ||
            (action === "void" && invoice.status === "open") ||
            (action === "pay" && invoice.status === "open" && new URLSearchParams(body).get("paid_out_of_band") === "true"));
        if (!allowed) {
          response.statusCode = invoice ? 400 : 404;
          response.end(JSON.stringify({ error: { code: invoice ? "invoice_wrong_state" : "resource_missing" } }));
          return;
        }
        if (request.method === "DELETE") {
          invoices.delete(id);
          response.end(JSON.stringify({ id, deleted: true }));
          return;
        }
        if (action === "finalize") invoice.status = "open";
        if (action === "void") invoice.status = "void";
        if (action === "send") counts.invoiceSends += 1;
        if (action === "pay") {
          invoice.status = "paid";
          invoice.paidOutOfBand = true;
          counts.outOfBandPays += 1;
          if (settings.stripeLosesPayAnswer) {
            settings.stripeLosesPayAnswer = false;
            settings.stripeFailingReads = settings.stripeReadsFailAfterLostAnswer;
            response.statusCode = 502;
            response.end(JSON.stringify({ error: { type: "api_error" } }));
            return;
          }
        }
        response.end(JSON.stringify(invoiceJson(id)));
      } else if (request.method === "POST" && /^\/2010-04-01\/Accounts\/AC\w+\/Messages\.json$/.test(url)) {
        const params = new URLSearchParams(body);
        const expected = `Basic ${Buffer.from(`${url.split("/")[3]}:${TWILIO_TOKEN}`).toString("base64")}`;
        if (request.headers.authorization !== expected) {
          response.statusCode = 401;
          response.end(JSON.stringify({ code: 20003 }));
          return;
        }
        if (twilioOptedOut.has(params.get("To"))) {
          response.statusCode = 400;
          response.end(JSON.stringify({ code: 21610, message: "Attempt to send to unsubscribed recipient" }));
          return;
        }
        if (twilioRefused.has(params.get("To"))) {
          response.statusCode = 400;
          response.end(JSON.stringify({ code: 21211, message: `The 'To' number ${params.get("To")} is not a valid phone number` }));
          return;
        }
        const sid = `SM${String(texts.length + 1).padStart(32, "0")}`;
        texts.push({ sid, to: params.get("To"), from: params.get("From"), body: params.get("Body"), media: params.getAll("MediaUrl") });
        response.statusCode = 201;
        response.end(JSON.stringify({ sid, status: "queued" }));
      } else if (request.method === "GET" && /^\/2010-04-01\/Accounts\/AC\w+\/Messages\/MM\w+\/Media(\.json|\/ME\w+)$/.test(url)) {
        // Twilio media: every MM text has one JPEG and one contact card. Needs the account's login.
        const expected = `Basic ${Buffer.from(`${url.split("/")[3]}:${TWILIO_TOKEN}`).toString("base64")}`;
        if (request.headers.authorization !== expected) {
          response.statusCode = 401;
          response.end(JSON.stringify({ code: 20003 }));
          return;
        }
        twilioMediaRequests.push(url);
        const messageSid = url.split("/")[5];
        if (url.endsWith("Media.json")) {
          response.end(JSON.stringify({ media_list: [{ sid: `ME${messageSid.slice(2, 34)}`, content_type: "image/jpeg" }, { sid: `MEvcard${messageSid.slice(2, 28)}`, content_type: "text/vcard" }] }));
        } else {
          response.setHeader("content-type", "image/jpeg");
          response.end(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64"));
        }
      } else if (request.method === "POST" && url === "/token") {
        response.end(JSON.stringify({ access_token: "stand-in-access-token" }));
      } else if (request.method === "GET" && url.startsWith("/gmail/v1/users/me/messages?")) {
        response.end(JSON.stringify({ messages: mailbox.map((message) => ({ id: message.id, threadId: message.threadId })) }));
      } else if (request.method === "GET" && url.startsWith("/gmail/v1/users/me/messages/")) {
        const message = mailbox.find((candidate) => candidate.id === url.split("/").at(-1).split("?")[0]);
        response.statusCode = message ? 200 : 404;
        response.end(JSON.stringify(message ? gmailJson(message) : {}));
      } else if (request.method === "GET" && url.startsWith("/Images/")) {
        // S&S product photos: a tiny JPEG for any image path.
        ssRequests.push(url);
        response.setHeader("content-type", "image/jpeg");
        response.end(Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==", "base64"));
      } else if (request.method === "GET" && url.startsWith("/v2/")) {
        // S&S Activewear: Gildan 5000 in three colors, and three more styles. It does not carry YP Classics.
        if (settings.ssDown) {
          response.statusCode = 500;
          response.end("{}");
          return;
        }
        const expected = `Basic ${Buffer.from("000000:functional-test-ss-key-not-real").toString("base64")}`;
        if (request.headers.authorization !== expected) {
          response.statusCode = 401;
          response.end("{}");
          return;
        }
        ssRequests.push(url);
        const style = { styleID: 39, partNumber: "00060", brandName: "Gildan", styleName: "5000", title: "Heavy Cotton T-Shirt", styleImage: "Images/Style/39_fm.jpg" };
        const otherStyles = [
          { styleID: 1717, brandName: "Comfort Colors", styleName: "1717", title: "Garment-Dyed Heavyweight T-Shirt" },
          { styleID: 112, brandName: "Richardson", styleName: "112", title: "Snapback Trucker Cap" },
          { styleID: 18500, brandName: "Gildan", styleName: "18500", title: "Heavy Blend™ Hooded Sweatshirt" },
        ];
        const otherId = otherStyles.find((option) => url.startsWith(`/v2/products/?styleid=${option.styleID}&`))?.styleID;
        if (otherId) {
          response.end(JSON.stringify(["Black", "White"].map((colorName) => ({ sku: `${otherId}${colorName}`, colorName, sizeName: "M", sizeOrder: "C", qty: 50, customerPrice: 6, colorFrontImage: `Images/Color/${otherId}${colorName}_f_fm.jpg` }))));
          return;
        }
        if (url.startsWith("/v2/styles/?search=")) {
          const term = decodeURIComponent(url.split("=")[1] ?? "").toLowerCase();
          const other = otherStyles.find((option) => `${option.brandName} ${option.styleName}`.toLowerCase() === term);
          if (other) {
            response.end(JSON.stringify([other]));
            return;
          }
          if (!"gildan 5000 heavy cotton t-shirt".includes(term)) {
            response.statusCode = 404;
            response.end("[]");
            return;
          }
          response.end(JSON.stringify([style]));
        } else if (url === "/v2/styles/?styleid=39") {
          response.end(JSON.stringify([style]));
        } else if (url.startsWith("/v2/products/?styleid=39")) {
          response.end(
            JSON.stringify([
              { sku: "B1", colorName: "Black", sizeName: "S", sizeOrder: "B", qty: 1520, customerPrice: 3.12, colorFrontImage: "Images/Color/17130_f_fm.jpg" },
              { sku: "B2", colorName: "Black", sizeName: "M", sizeOrder: "C", qty: 0, customerPrice: 3.12 },
              { sku: "B3", colorName: "Black", sizeName: "2XL", sizeOrder: "F", qty: 88, customerPrice: 4.87 },
              { sku: "W1", colorName: "White", sizeName: "S", sizeOrder: "B", qty: 640, customerPrice: 2.68, colorFrontImage: "Images/Color/17131_f_fm.jpg", colorBackImage: "Images/Color/17131_b_fm.jpg" },
              { sku: "N1", colorName: "Navy", sizeName: "S", sizeOrder: "B", qty: 300, customerPrice: 3.12, colorFrontImage: "Images/Color/17132_f_fm.jpg" },
            ]),
          );
        } else {
          response.statusCode = 404;
          response.end("[]");
        }
      } else if (url.endsWith("/emails")) {
        emails.push(JSON.parse(body));
        response.end(JSON.stringify({ id: "stand-in" }));
      } else {
        response.statusCode = 404;
        response.end("{}");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    origin: `http://127.0.0.1:${port}`,
    emails,
    checkouts,
    settings,
    ssRequests,
    instagramRequests,
    tiktokRequests,
    /** Stands in for a customer completing Stripe's payment page. */
    pay: (id) => {
      checkouts.get(id).paid = true;
    },
    invoices,
    customers,
    counts,
    paymentRecords,
    /** Stands in for Stripe's 24-hour idempotency keys running out. */
    forgetIdempotencyKeys: () => idempotent.clear(),
    mailbox,
    /** Puts an email in the stand-in mailbox, as if a customer had just sent it. */
    deliver: (message) => {
      mailbox.push({ date: Date.now(), ...message });
    },
    /** Stands in for a customer paying an invoice on Stripe's page. */
    payInvoice: (id) => {
      invoices.get(id).status = "paid";
    },
    texts,
    twilioMediaRequests,
    conversationsRead,
    smsPrompts,
    mockupRequests,
    /** Stands in for Twilio blocking a number that replied STOP. */
    twilioOptOut: (phone) => twilioOptedOut.add(phone),
    twilioRefuse: (phone) => twilioRefused.add(phone),
    /** A Twilio incoming-text post: the form body and its X-Twilio-Signature, signed the way Twilio signs. */
    twilioSigned: (url, fields, token = TWILIO_TOKEN) => {
      const params = new URLSearchParams(fields);
      let data = url;
      for (const name of [...new Set(params.keys())].sort()) for (const value of params.getAll(name)) data += name + value;
      return { body: params.toString(), signature: createHmac("sha1", token).update(data, "utf8").digest("base64") };
    },
    /** A webhook body and signature header made the way Stripe makes them, with the test signing secret. */
    signedEvent: (event, secret = WEBHOOK_SECRET) => {
      const body = JSON.stringify(event);
      const timestamp = Math.floor(Date.now() / 1000);
      return { body, header: `t=${timestamp},v1=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")},v0=ignored` };
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
