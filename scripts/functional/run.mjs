// Functional tests: starts the built site against a local test database and local stand-in services,
// then drives the intake chat through its API and the invoicing pages through their forms. Run with:  npm run test:functional
//
// Safety: stops before doing anything if the test database is missing or not local. The site under
// test gets an environment built from scratch, so no real key or address can reach it.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import net from "node:net";

import pg from "pg";

import { runCustomerImportChecks } from "./customer-import.mjs";
import { runInvoicingChecks } from "./invoicing.mjs";
import { isolatedEnvironment, isolationProblems } from "./isolation.mjs";
import { runSchemaSetupChecks } from "./schema-setup.mjs";
import { startStandIns } from "./stand-ins.mjs";

const problems = isolationProblems(process.env);
if (problems.length > 0) {
  console.error("Functional tests did not run:\n" + problems.map((problem) => `  - ${problem}`).join("\n"));
  process.exit(1);
}

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const failures = [];
function check(name, passed, detail = "") {
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${passed || !detail ? "" : `: ${detail}`}`);
  if (!passed) failures.push(name);
}

const standIns = await startStandIns();
const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const site = spawn("npx", ["next", "start", "-p", String(port), "-H", "127.0.0.1"], {
  env: isolatedEnvironment(process.env, standIns.origin, origin),
  stdio: ["ignore", "pipe", "pipe"],
});
let siteLog = "";
site.stdout.on("data", (chunk) => (siteLog += chunk));
site.stderr.on("data", (chunk) => (siteLog += chunk));

const database = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });

try {
  let ready = false;
  for (let attempt = 0; attempt < 60 && !ready; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    ready = await fetch(`${origin}/robots.txt`).then((response) => response.ok, () => false);
  }
  if (!ready) throw new Error("The site did not start. Run `npm run build` first.\n" + siteLog.slice(-2000));
  await database.connect();
  await runSchemaSetupChecks({ databaseUrl: process.env.TEST_DATABASE_URL, check });
  // Earlier runs against this test database must not count toward this run's rate limits.
  await database.query("DELETE FROM rate_limits").catch(() => {});

  const conversationId = randomUUID();
  const turn = (extra = {}) =>
    fetch(`${origin}/api/intake`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversationId,
        artworkAttached: false,
        mockupShown: false,
        itemPhotoAttached: false,
        messages: [{ role: "user", content: "50 navy polos, logo on the left chest, shipped to 92401" }],
        ...extra,
      }),
    });
  const row = async () =>
    (await database.query("SELECT status, customer_email, transcript FROM quotes WHERE id = $1", [conversationId])).rows[0];

  check("home page loads", (await fetch(origin)).status === 200);

  const first = await turn();
  const firstBody = await first.json();
  check("chat answers", first.status === 200 && typeof firstBody.reply === "string", JSON.stringify(firstBody).slice(0, 200));
  check("chat asks for contact details once the order is complete", firstBody.needsContact === true && firstBody.complete === false);
  check("estimate comes from the rate card", typeof firstBody.estimate?.perPieceLow === "number");
  check("the assistant's reply never contains a price", !/\$\s?\d/.test(firstBody.reply ?? ""));
  check("unfinished chat is saved as in progress", (await row())?.status === "in-progress");
  check("no owner alert before contact details", standIns.emails.length === 0);

  const usage = (await database.query("SELECT kind, model, input_tokens, output_tokens, cost_usd FROM api_usage WHERE quote_id = $1", [conversationId])).rows;
  check(
    "the chat reply's cost is recorded against the request",
    usage.length === 1 && usage[0].kind === "chat" && usage[0].input_tokens === 3000 && Math.abs(usage[0].cost_usd - 0.0005) < 1e-9,
    JSON.stringify(usage),
  );

  const contact = { name: "Test Person", email: "person@example.test", phone: "(909) 555-0100" };
  check("an invalid email is rejected", (await turn({ contact: { ...contact, email: "not-an-email" } })).status === 400);
  check("an invalid phone number is rejected", (await turn({ contact: { ...contact, phone: "123" } })).status === 400);

  // The name is all the customer gives up front.
  const named = await (await turn({ contact: { name: "Test Person" } })).json();
  const namedRow = (await database.query("SELECT status, customer_name, customer_email, customer_phone FROM quotes WHERE id = $1", [conversationId])).rows[0];
  check("with only a name, the chat is saved under that name and stays in progress", namedRow?.customer_name === "Test Person" && namedRow?.status === "in-progress" && named.complete === false);
  check("the final form is told to ask for email and phone", named.needsContact === true && JSON.stringify(named.missingContact) === '["email","phone"]');

  // The phone number given partway through is saved at once.
  const post = (path, body) => fetch(`${origin}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  check("a bad phone number is refused by the phone box", (await post("/api/intake/contact", { conversationId, phone: "12" })).status === 400);
  const phoneSaved = await (await post("/api/intake/contact", { conversationId, phone: "(909) 555-0100" })).json();
  const phoneRow = (await database.query("SELECT customer_phone, customer_name FROM quotes WHERE id = $1", [conversationId])).rows[0];
  check("the phone number is on file before the chat is finished", phoneSaved.saved === true && phoneRow?.customer_phone === "(909) 555-0100" && phoneRow?.customer_name === "Test Person");
  const withPhone = await (await turn({ contact: { name: "Test Person", phone: "(909) 555-0100" } })).json();
  check("with a phone on file, the final form only asks for email", JSON.stringify(withPhone.missingContact) === '["email"]' && withPhone.complete === false);
  check("no owner alert until the request is complete", standIns.emails.length === 0);

  // A follow-up link reopens the unfinished chat, and details already on file are kept.
  const resume = await (await fetch(`${origin}/api/intake/resume?conversationId=${conversationId}`)).json();
  check(
    "an unfinished chat can be reopened with its conversation and name",
    resume.resumable === true && resume.name === "Test Person" && resume.hasPhone === true && resume.messages?.some((turn) => turn.content.includes("50 navy polos")),
    JSON.stringify(resume).slice(0, 200),
  );
  check("reopening does not hand back the email or phone", !JSON.stringify(resume).includes("555-0100") && !("email" in resume) && !("phone" in resume));
  check("an unknown chat cannot be reopened", (await (await fetch(`${origin}/api/intake/resume?conversationId=${randomUUID()}`)).json()).resumable === false);
  const reopened = await (await turn({ contact: { name: "Test Person" } })).json();
  const keptRow = (await database.query("SELECT customer_phone FROM quotes WHERE id = $1", [conversationId])).rows[0];
  check("a turn that sends only the name keeps the phone on file", keptRow?.customer_phone === "(909) 555-0100" && JSON.stringify(reopened.missingContact) === '["email"]');

  const done = await turn({ contact });
  const doneBody = await done.json();
  check("request completes with contact details", done.status === 200 && doneBody.complete === true);
  const saved = await row();
  check("quote is saved awaiting approval with the email", saved?.status === "awaiting-approval" && saved?.customer_email === "person@example.test");
  const savedZip = (await database.query("SELECT destination_zip, customer_phone FROM quotes WHERE id = $1", [conversationId])).rows[0];
  check("the phone is saved and the ZIP comes from the conversation", savedZip?.destination_zip === "92401" && savedZip?.customer_phone === "(909) 555-0100");
  check("the conversation is saved", Array.isArray(saved?.transcript) && saved.transcript.length >= 2);
  check("one owner alert went to the stand-in, to the test address", standIns.emails.length === 1 && standIns.emails[0].to?.[0] === "owner@example.test");
  check("the back office requires sign-in", (await fetch(`${origin}/admin`, { redirect: "manual" })).status !== 200);

  const status = async () => (await fetch(`${origin}/api/intake/status?conversationId=${conversationId}`)).json();
  check("the chat sees the request as under review, with no links", (await status()).stage === "reviewing" && (await status()).payUrl === null);

  // Stand in for the owner approving a price in the back office.
  const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  await database.query(
    `UPDATE quotes SET status = 'approved', public_token = $2, final_per_piece = 12, final_setup_fee = 0,
       other_charges = 0, final_total = 600, decided_at = now() WHERE id = $1`,
    [conversationId, token],
  );
  const follow = (path) => fetch(`${origin}${path}`, { redirect: "manual" });
  const beforeSend = await follow(`/q/${token}/pay`);
  check(
    "the payment link does nothing until the owner sends it",
    beforeSend.status === 303 && beforeSend.headers.get("location")?.endsWith(`/q/${token}`) && standIns.checkouts.size === 0,
    `${beforeSend.status} ${beforeSend.headers.get("location")}`,
  );
  const approvedStatus = await status();
  check("the chat sees the approved quote but no payment link yet", approvedStatus.stage === "approved" && approvedStatus.payUrl === null && approvedStatus.quoteUrl?.endsWith(`/q/${token}`));
  const quotePage = await (await fetch(`${origin}/q/${token}`)).text();
  check("the quote page has no pay button before the link is sent", !quotePage.includes("$ACTION_ID_") && quotePage.includes("payment link is on its way"));

  // Stand in for the owner clicking "Send payment link to customer".
  await database.query("UPDATE quotes SET payment_link_sent_at = now() WHERE id = $1", [conversationId]);
  const readyStatus = await status();
  check("the chat receives the payment link once it is sent", readyStatus.stage === "ready-to-pay" && readyStatus.payUrl?.endsWith(`/q/${token}/pay`));
  const afterSend = await follow(`/q/${token}/pay`);
  const checkoutId = [...standIns.checkouts.keys()][0];
  const checkout = standIns.checkouts.get(checkoutId);
  check("the payment link opens Stripe checkout", afterSend.status === 303 && afterSend.headers.get("location") === `https://checkout.stand-in.test/${checkoutId}`);
  check("the checkout is for the approved total", checkout?.amount === 60000, String(checkout?.amount));
  check(
    "Stripe is asked to collect the billing address and company name",
    checkout?.params.get("billing_address_collection") === "required" && checkout?.params.get("custom_fields[0][key]") === "company",
  );
  await follow(`/q/${token}/pay`);
  check("opening the link again reuses the same checkout", standIns.checkouts.size === 1);

  // Stand in for the customer paying on Stripe's page and returning to the site.
  const emailsBeforePayment = standIns.emails.length;
  standIns.pay(checkoutId);
  const paidPage = await (await fetch(`${origin}/q/${token}?paid=1`)).text();
  const paidRow = (await database.query("SELECT status, amount_paid, billing_line1, billing_zip, company_name FROM quotes WHERE id = $1", [conversationId])).rows[0];
  check("the order moves to paid by itself", paidRow?.status === "paid" && Number(paidRow?.amount_paid) === 600 && paidPage.includes("Payment received"));
  check("billing details from Stripe are saved", paidRow?.billing_line1 === "1 Test Street" && paidRow?.billing_zip === "92373" && paidRow?.company_name === "Test Company");
  const paidEmail = standIns.emails[emailsBeforePayment];
  check(
    "one paid alert went to the owner",
    standIns.emails.length === emailsBeforePayment + 1 && paidEmail?.to?.[0] === "owner@example.test" && paidEmail?.subject?.startsWith("Paid:"),
    JSON.stringify(paidEmail ?? null).slice(0, 200),
  );
  await fetch(`${origin}/q/${token}`);
  check("viewing the page again does not send a second alert", standIns.emails.length === emailsBeforePayment + 1);
  check("the chat sees the payment", (await status()).stage === "paid");
  check("a finished request cannot be reopened as a chat", (await (await fetch(`${origin}/api/intake/resume?conversationId=${conversationId}`)).json()).resumable === false);

  await runInvoicingChecks({ origin, database, standIns, check });
  await runCustomerImportChecks({ origin, database, standIns, check });
} catch (error) {
  check("functional run", false, error instanceof Error ? error.message : String(error));
} finally {
  await database.end().catch(() => {});
  site.kill("SIGTERM");
  await standIns.close();
}

console.log(failures.length === 0 ? "\nAll functional tests passed." : `\n${failures.length} functional test(s) failed.`);
process.exit(failures.length === 0 ? 0 : 1);
