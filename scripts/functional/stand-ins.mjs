// Local stand-ins for OpenAI, Resend, Stripe, Gmail, Twilio and Lob, used only by the functional tests.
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
  const settings = { turnsBeforeComplete: 1, followUpWithPrice: false, smsReplyWithPrice: false, brief: {}, pictureKind: "logo", mockupFails: false, mockupDelay: 0, ssDown: false, stripeExtraOnDraft: 0, stripeExtraIgnoresParams: false };
  /** The system prompts of text-message chat turns, so tests can check the rules sent to the model. */
  const smsPrompts = [];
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
  const counts = { invoiceSends: 0, replays: 0, outOfBandPays: 0 };
  const invoiceJson = (id) => {
    const invoice = invoices.get(id);
    return {
      id,
      object: "invoice",
      status: invoice.status,
      total: invoice.lines.reduce((sum, line) => sum + line.amount, 0),
      amount_paid: invoice.status === "paid" && !invoice.paidOutOfBand ? invoice.lines.reduce((sum, line) => sum + line.amount, 0) : 0,
      paid_out_of_band: Boolean(invoice.paidOutOfBand),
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
        ...(message.csv !== undefined ? [{ mimeType: "text/csv", filename: message.csvName ?? "FBN Listing.csv", body: { attachmentId: `att${message.id}`, size: Buffer.byteLength(message.csv) } }] : []),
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
  // Lob: postcards by id, as the site created them, and responses by Idempotency-Key, as Lob keeps them.
  const postcards = [];
  const lobIdempotent = new Map();
  const lobVerifications = [];
  // S&S Activewear: every lookup the site made.
  const ssRequests = [];
  const server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      response.setHeader("content-type", "application/json");
      const url = request.url ?? "";
      if (url.endsWith("/chat/completions")) {
        const schemaName = JSON.parse(body).response_format?.json_schema?.name;
        if (schemaName === "email_order") {
          const emailText = JSON.parse(body).messages?.at(-1)?.content ?? "";
          response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(readEmails(emailText)) } }], usage: { prompt_tokens: 900, completion_tokens: 120 } }));
          return;
        }
        if (schemaName === "fbn_sort") {
          // Picks any name with "RANGE" or "DENTAL" in it and skips the rest; answers nothing when told to fail.
          if (settings.fbnSortFails) {
            response.statusCode = 500;
            response.end("{}");
            return;
          }
          const list = JSON.parse(body).messages.at(-1).content.split("\n").filter((line) => /^\d+\. /.test(line));
          const results = list.map((line) => ({ id: Number(line.split(".")[0]), decision: /RANGE|DENTAL/.test(line) ? "pick" : "skip", reason: /RANGE|DENTAL/.test(line) ? "looks like a crew <b>business</b>" : "vague name" }));
          response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ results }) } }], usage: { prompt_tokens: 700, completion_tokens: 90 } }));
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
      } else if (request.method === "GET" && /^\/gmail\/v1\/users\/me\/messages\/[^/]+\/attachments\/[^/?]+$/.test(url)) {
        const message = mailbox.find((candidate) => `att${candidate.id}` === url.split("/").at(-1));
        response.statusCode = message ? 200 : 404;
        response.end(JSON.stringify(message ? { data: Buffer.from(message.csv).toString("base64url"), size: Buffer.byteLength(message.csv) } : {}));
      } else if (request.method === "POST" && url.startsWith("/v1/us_verifications")) {
        // Lob address check. Like Lob's test mode it gives no verdict, except for streets marked UNDELIVERABLE.
        const input = JSON.parse(body);
        lobVerifications.push(input);
        const answer = () => response.end(JSON.stringify({ deliverability: /UNDELIVERABLE/i.test(input.primary_line ?? "") ? "undeliverable" : "", primary_line: "", secondary_line: "", components: {} }));
        // With holdLobVerify set, the answer waits until a test clears it, to act in the middle of a send.
        if (!settings.holdLobVerify) answer();
        else {
          const waiting = setInterval(() => {
            if (settings.holdLobVerify) return;
            clearInterval(waiting);
            answer();
          }, 20);
        }
      } else if (request.method === "POST" && url.startsWith("/v1/postcards")) {
        if (request.headers.authorization !== `Basic ${Buffer.from("test_functionalstandin0000:").toString("base64")}`) {
          response.statusCode = 401;
          response.end(JSON.stringify({ error: { message: "Your API key is not valid.", status_code: 401 } }));
          return;
        }
        if (settings.lobDown) {
          response.statusCode = 503;
          response.end("{}");
          return;
        }
        const key = request.headers["idempotency-key"];
        if (key && lobIdempotent.has(key)) {
          counts.lobReplays = (counts.lobReplays ?? 0) + 1;
          response.end(JSON.stringify(lobIdempotent.get(key)));
          return;
        }
        const input = JSON.parse(body);
        const problems = [
          ...(input.size === "4x6" ? [] : ["size"]),
          ...(input.mail_type === "usps_first_class" ? [] : ["mail_type"]),
          ...(input.use_type === "marketing" ? [] : ["use_type"]),
          ...(/^tmpl_/.test(input.front ?? "") && /^tmpl_/.test(input.back ?? "") ? [] : ["templates"]),
          ...(input.to?.name && input.to.name.length <= 40 && input.to.address_line1 && input.to.address_zip ? [] : ["to"]),
          ...((input.from?.name ?? input.from?.company) && input.from.address_line1 ? [] : ["from"]),
          ...(typeof input.merge_variables?.business_name === "string" && typeof input.merge_variables?.first_name === "string" ? [] : ["merge_variables"]),
        ];
        if (problems.length > 0) {
          response.statusCode = 422;
          response.end(JSON.stringify({ error: { message: `bad ${problems.join(", ")}`, status_code: 422 } }));
          return;
        }
        const postcard = { id: `psc_standin${String(postcards.length + 1).padStart(6, "0")}`, url: `https://lob-assets.stand-in.test/psc_${postcards.length + 1}.pdf`, expected_delivery_date: "2026-12-28", object: "postcard" };
        postcards.push({ ...postcard, request: input, key });
        if (key) lobIdempotent.set(key, postcard);
        response.end(JSON.stringify(postcard));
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
    /** Stands in for a customer completing Stripe's payment page. */
    pay: (id) => {
      checkouts.get(id).paid = true;
    },
    invoices,
    customers,
    counts,
    mailbox,
    postcards,
    lobVerifications,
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
