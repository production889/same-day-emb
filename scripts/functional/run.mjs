// Functional tests: starts the built site against a local test database and local stand-in services,
// then drives the intake chat through its API. Run with:  npm run test:functional
//
// Safety: stops before doing anything if the test database is missing or not local. The site under
// test gets an environment built from scratch, so no real key or address can reach it.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import net from "node:net";

import pg from "pg";

import { isolatedEnvironment, isolationProblems } from "./isolation.mjs";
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

  const bad = await turn({ contact: { name: "Test Person", email: "not-an-email", phone: "" } });
  check("an invalid email is rejected", bad.status === 400);

  const done = await turn({ contact: { name: "Test Person", email: "person@example.test", phone: "" } });
  const doneBody = await done.json();
  check("request completes with contact details", done.status === 200 && doneBody.complete === true);
  const saved = await row();
  check("quote is saved awaiting approval with the email", saved?.status === "awaiting-approval" && saved?.customer_email === "person@example.test");
  check("the conversation is saved", Array.isArray(saved?.transcript) && saved.transcript.length >= 2);
  check("one owner alert went to the stand-in, to the test address", standIns.emails.length === 1 && standIns.emails[0].to?.[0] === "owner@example.test");
  check("the back office requires sign-in", (await fetch(`${origin}/admin`, { redirect: "manual" })).status !== 200);

  // Stand in for the owner's approval, then submit the customer's billing form the way a browser without
  // JavaScript would: a plain form post carrying the server action's id from the page.
  const token = randomUUID().replace(/-/g, "") + randomUUID().replace(/-/g, "");
  await database.query(
    `UPDATE quotes SET status = 'approved', public_token = $2, final_per_piece = 12, final_setup_fee = 0,
       other_charges = 0, final_total = 600, decided_at = now() WHERE id = $1`,
    [conversationId, token],
  );
  const submitBilling = async (line1) => {
    const page = await (await fetch(`${origin}/q/${token}${line1 === "1 Test Street" ? "" : "?edit=1"}`)).text();
    const actionField = [...page.matchAll(/name="(\$ACTION_ID_[0-9a-f]+)"/g)].map((match) => match[1])[0];
    if (!actionField) throw new Error("The billing form was not found on the customer page.");
    const form = new FormData();
    form.set(actionField, "");
    for (const [key, value] of Object.entries({ token, companyName: "", line1, line2: "", city: "Redlands", state: "ca", zip: "92373" })) {
      form.set(key, value);
    }
    return fetch(`${origin}/q/${token}`, { method: "POST", body: form, redirect: "manual" });
  };
  const emailsBefore = standIns.emails.length;
  await submitBilling("1 Test Street");
  const accepted = (await database.query("SELECT customer_accepted_at, billing_line1 FROM quotes WHERE id = $1", [conversationId])).rows[0];
  check("the customer's billing details are saved", accepted?.customer_accepted_at !== null && accepted?.billing_line1 === "1 Test Street");
  const billingEmail = standIns.emails[emailsBefore];
  check(
    "one billing alert went to the owner, with the address and quote link",
    standIns.emails.length === emailsBefore + 1 &&
      billingEmail?.to?.[0] === "owner@example.test" &&
      billingEmail?.subject?.startsWith("Ready for payment link:") &&
      billingEmail?.text?.includes("1 Test Street") &&
      billingEmail?.text?.includes("Redlands, CA 92373") &&
      billingEmail?.text?.includes(`/admin/quotes/${conversationId}`),
    JSON.stringify(billingEmail ?? null).slice(0, 300),
  );
  await submitBilling("2 Test Street");
  check(
    "a correction sends an 'updated' alert",
    standIns.emails.length === emailsBefore + 2 && standIns.emails.at(-1)?.subject?.startsWith("Billing details updated:"),
  );
} catch (error) {
  check("functional run", false, error instanceof Error ? error.message : String(error));
} finally {
  await database.end().catch(() => {});
  site.kill("SIGTERM");
  await standIns.close();
}

console.log(failures.length === 0 ? "\nAll functional tests passed." : `\n${failures.length} functional test(s) failed.`);
process.exit(failures.length === 0 ? 0 : 1);
