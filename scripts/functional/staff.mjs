// Functional checks for staff logins: setting a password from the private link, and what each role can
// reach. Called by invoicing.mjs, signed in as the owner, with that run's customers, quotes and invoices.
import { runDigitizingChecks } from "./digitizing.mjs";
import { runInventoryChecks } from "./inventory.mjs";
import { runMarketingChecks } from "./marketing.mjs";
import { runProductionChecks } from "./production.mjs";
import { runTaggingChecks } from "./tagging.mjs";
import { runTeamMessageChecks, runTeamMessageRoleChecks } from "./team-messages.mjs";
import { runTextInvoiceChecks } from "./text-invoice.mjs";

export async function runStaffChecks({ origin, check, page, submit, post, formOn, one, database, standIns }) {
  await database.query("DELETE FROM staff; DELETE FROM text_notes; DELETE FROM team_messages; DELETE FROM team_members; DELETE FROM team_threads WHERE kind <> 'shop'");
  const as = (cookie) => ({
    get: (path) => fetch(`${origin}${path}`, { headers: { cookie }, redirect: "manual" }),
    post: (path, body) => fetch(`${origin}${path}`, { method: "POST", headers: { cookie, origin }, body, redirect: "manual" }),
    // Any method and headers, for the steps of an upload in parts.
    send: (method, path, body, headers = {}) => fetch(`${origin}${path}`, { method, headers: { cookie, origin, ...headers }, body, redirect: "manual" }),
  });
  const cookieFrom = (response) => (response.headers.getSetCookie?.() ?? []).map((value) => value.split(";")[0]).join("; ");
  const visitor = as("");
  const signIn = async (username, password) => {
    const fields = formOn(await (await visitor.get("/admin/sign-in")).text(), "password");
    fields.set("username", username);
    fields.set("password", password);
    const response = await visitor.post("/admin/sign-in", fields);
    return { location: response.headers.get("location"), cookie: cookieFrom(response) };
  };
  const linkIn = (html) => html.match(/\/admin\/welcome\/([\w-]{20,100})/)?.[0] ?? null;
  const addPerson = async (name, username, role) => linkIn(await (await submit("/admin/staff", "Add person", { name, username, role })).response.text());
  const choose = async (link, password, again = password) => {
    const fields = formOn(await (await visitor.get(link)).text(), "Save and sign in");
    if (fields === null) return { location: null, cookie: "" };
    fields.set("password", password);
    fields.set("again", again);
    const response = await visitor.post(link, fields);
    return { location: response.headers.get("location"), cookie: cookieFrom(response) };
  };

  check("the owner has a Staff tab", (await page("/admin/customers")).includes('href="/admin/staff"'));
  const jennyLink = await addPerson("Jenny", "Jenny", "production");
  const jennyRow = await one("SELECT * FROM staff WHERE username = 'jenny'");
  check("the owner can add a person and gets a private link, stored only as a hash", jennyLink !== null && jennyRow?.role === "production" && jennyRow.password_hash === null && !JSON.stringify(jennyRow).includes(jennyLink.split("/").at(-1)));
  // The owner emails a new link from the same box it is shown in.
  const samAdded = await (await submit("/admin/staff", "Add person", { name: "Sam Lee", username: "sam", role: "production" })).response.text();
  const samLink = linkIn(samAdded);
  const emailForm = (to) => {
    const fields = formOn(samAdded, "Send email");
    fields.set("to", to);
    return fields;
  };
  const emailsBefore = standIns.emails.length;
  await post("/admin/staff", emailForm("not an email"));
  await visitor.post("/admin/staff", emailForm("sam@example.test"));
  check("a link isn't emailed to a bad address, or for anyone but the owner", standIns.emails.length === emailsBefore);
  await post("/admin/staff", emailForm(" Sam@Example.test "));
  const linkEmail = standIns.emails.at(-1);
  check("the owner can email someone their link and username", standIns.emails.length === emailsBefore + 1 && linkEmail.to?.[0] === "sam@example.test" && linkEmail.text.includes(`${origin}${samLink}`) && linkEmail.text.includes("Your username is sam."), JSON.stringify(linkEmail));
  await choose(samLink, "needle and thread");
  await post("/admin/staff", emailForm("sam@example.test"));
  check("a used link isn't emailed", standIns.emails.length === emailsBefore + 1);
  await database.query("DELETE FROM staff WHERE username = 'sam'");
  check("a username can't be used twice, and owner is reserved", (await addPerson("Other", "jenny", "production")) === null && (await addPerson("Other", "owner", "front-office")) === null);
  check("nobody can sign in before choosing a password", (await signIn("jenny", "")).location?.includes("error=wrong"));
  check("a short or mistyped password is refused", (await choose(jennyLink, "short")).location?.includes("error=short") && (await choose(jennyLink, "thread and needle", "thread and noodle")).location?.includes("error=different"));
  const jennyFirst = await choose(jennyLink, "thread and needle");
  const stored = await one("SELECT password_hash FROM staff WHERE username = 'jenny'");
  check("choosing a password signs them in to their own page, and only a hash is kept", jennyFirst.location === "/admin/inbox" && (await (await as(jennyFirst.cookie).get("/admin/inbox")).text()).includes("Signed in as") && !stored.password_hash.includes("thread"), String(jennyFirst.location));
  check("the link works only once", (await (await visitor.get(jennyLink)).text()).includes("Link not valid"));
  check("a wrong password or unknown username gets the same answer", (await signIn("jenny", "not the password")).location === (await signIn("nobody", "thread and needle")).location);
  const jennyIn = await signIn(" JENNY ", "thread and needle");
  const jenny = as(jennyIn.cookie);
  check("they can sign in with their username", jennyIn.location === "/admin/inbox");

  // Production staff reach nothing but their own page, however they ask.
  const quote = await one("SELECT id FROM quotes ORDER BY created_at LIMIT 1");
  const invoice = await one("SELECT id, customer_id FROM invoices WHERE customer_id IS NOT NULL LIMIT 1");
  const media = await one("SELECT id FROM sms_media LIMIT 1");
  const pages = ["/admin", "/admin?status=paid", `/admin/quotes/${quote.id}`, "/admin/invoices", ...["", "/production", "/receipt", "/remind", "/slip"].map((part) => `/admin/invoices/${invoice.id}${part}`), "/admin/customers", "/admin/customers/import", `/admin/customers/${invoice.customer_id}`, "/admin/texts", "/admin/texts?new=1", "/admin/texts?phone=%2B16265550155", "/admin/blanks", "/admin/inventory", "/admin/pricing", "/admin/spend", "/admin/review", "/admin/staff"];
  const opened = [];
  for (const path of pages) {
    const response = await jenny.get(path);
    const body = await response.text();
    // A redirect can be answered with a page that sends the browser on, so look for the destination too.
    if (response.headers.get("location") !== "/admin/inbox" && !body.includes("/admin/inbox")) opened.push(`${path} ${response.status}`);
    if (body.includes("Back office sections") || body.includes("Conversations")) opened.push(`${path} shows content`);
  }
  check("production staff are sent away from every other page", opened.length === 0, opened.join(", "));
  const routes = await Promise.all([jenny.get(`/admin/texts/pictures/${media.id}`), jenny.get("/admin/blanks/lookup?style=K500"), jenny.get("/admin/blanks/image?path=x"), jenny.post("/admin/attachments", new FormData()), jenny.post("/admin/attachments/uploads", "{}"), jenny.post("/admin/customers/import/files", new FormData()), jenny.post("/admin/customers/import/plan", "{}")]);
  check("production staff can't open files, pictures or look-ups by address", routes.every((response, index) => response.status === (index === 0 ? 404 : 401)), JSON.stringify(routes.map((response) => response.status)));
  // The owner's own forms, posted with Jenny's login.
  const texts = standIns.texts.length;
  const textForm = formOn(await page("/admin/texts?new=1"), "Send text");
  textForm.set("to", "626 555 0155");
  textForm.set("body", "Should not go out");
  const staffForm = formOn(await page("/admin/staff"), "Add person");
  staffForm.set("name", "Sneaky");
  staffForm.set("username", "sneaky");
  staffForm.set("role", "front-office");
  const roleForm = formOn(await page("/admin/staff"), "Save role");
  roleForm.set("role", "front-office");
  const forced = [await jenny.post("/admin/inbox", textForm), await jenny.post("/admin/texts?new=1", textForm), await jenny.post("/admin/inbox", staffForm), await jenny.post("/admin/inbox", roleForm)];
  check(
    "production staff can't run the owner's actions by posting them",
    standIns.texts.length === texts && (await one("SELECT count(*)::int AS n FROM staff WHERE username = 'sneaky'")).n === 0 && (await one("SELECT role FROM staff WHERE username = 'jenny'")).role === "production",
    JSON.stringify(forced.map((response) => response.status)),
  );

  // Front office: the daily work, without spend, review or staff.
  const maria = as((await choose(await addPerson("Maria", "maria", "front-office"), "boxes of blank hats")).cookie);
  const mariaQuotes = await (await maria.get("/admin")).text();
  check("the front office sees quotes, invoices, customers and texts", mariaQuotes.includes("Back office sections") && (await Promise.all(["/admin/invoices", "/admin/customers", "/admin/texts", `/admin/quotes/${quote.id}`].map(async (path) => (await maria.get(path)).status))).every((status) => status === 200));
  check("the front office isn't offered spend, review or staff, and can't open them", !/\/admin\/(spend|review|staff)"/.test(mariaQuotes) && !(await (await maria.get(`/admin/quotes/${quote.id}`)).text()).includes("AI cost of this request") && (await Promise.all(["/admin/spend", "/admin/review", "/admin/staff"].map(async (path) => (await maria.get(path)).headers.get("location")))).every((location) => location === "/admin"));
  const mariaText = formOn(await (await maria.get("/admin/texts?new=1")).text(), "Send text");
  mariaText.set("to", "626 555 0155");
  mariaText.set("body", "Maria here, your hats are ready.");
  const mariaSent = await maria.post("/admin/texts?new=1", mariaText);
  const signed = await one("SELECT sent_by FROM sms_messages WHERE body = 'Maria here, your hats are ready.'");
  check("a text records who wrote it, and only staff see that", mariaSent.headers.get("location")?.includes("text=sent") && signed?.sent_by === "Maria" && standIns.texts.at(-1).body === "Maria here, your hats are ready." && (await page("/admin/texts?phone=%2B16265550155")).replace(/<!-- -->/g, "").includes("New text · Maria"));

  await runTaggingChecks({ visitor, jenny, maria, check, page, post, formOn, one, database, standIns });
  await runTeamMessageChecks({ jenny, maria, check, page, post, formOn, one, database });
  await runProductionChecks({ visitor, jenny, maria, addPerson, check, page, post, formOn, one, database });
  await runInventoryChecks({ jenny, maria, check, page, post, formOn, one, database });
  await runDigitizingChecks({ as, visitor, jenny, maria, addPerson, submit, choose, check, page, post, formOn, one, database, standIns });
  await runMarketingChecks({ as, visitor, jenny, maria, addPerson, choose, check, page, submit, post, formOn, one, database });
  await runTextInvoiceChecks({ jenny, maria, check, formOn, one, database, standIns });
  await runTeamMessageRoleChecks({ as, visitor, jenny, choose, submit, check, page, formOn, one, database });

  // Resetting, changing a role and turning off.
  const personForm = async (username, marker) => {
    const { id } = await one("SELECT id FROM staff WHERE username = $1", [username]);
    const form = (await page("/admin/staff")).split("<form").slice(1).map((part) => part.split("</form>")[0]).find((part) => part.includes(id) && part.includes(marker));
    return formOn(`<form${form}</form>`, marker);
  };
  const owner = (fields) => post("/admin/staff", fields);
  const resetLink = linkIn(await (await owner(await personForm("jenny", "Reset password"))).text());
  check("until a reset link is used, the old password and sign-ins keep working", resetLink !== null && (await jenny.get("/admin/inbox")).status === 200);
  const jennyAgain = await choose(resetLink, "a brand new password");
  check("a reset signs out every other device and ends the old password", (await jenny.get("/admin/inbox")).headers.get("location") === "/admin/sign-in" && (await signIn("jenny", "thread and needle")).location?.includes("error=wrong") && (await as(jennyAgain.cookie).get("/admin/inbox")).status === 200);
  await owner(await personForm("maria", "Turn off login"));
  check("turning off a login signs them out at once, and they can't sign back in", (await maria.get("/admin")).headers.get("location") === "/admin/sign-in" && (await signIn("maria", "boxes of blank hats")).location?.includes("error=wrong"));
  const forged = await as(`sde_admin=staff.${"a".repeat(43)}`).get("/admin/inbox");
  check("a made-up session is refused", forged.headers.get("location") === "/admin/sign-in");
  const out = formOn(await (await as(jennyAgain.cookie).get("/admin/inbox")).text(), "Sign out");
  await as(jennyAgain.cookie).post("/admin/inbox", out);
  check("signing out ends the session, not just the cookie", (await as(jennyAgain.cookie).get("/admin/inbox")).headers.get("location") === "/admin/sign-in");
  for (let attempt = 0; attempt < 11; attempt += 1) await signIn("jenny", "guess");
  const ownerStill = await visitor.get("/admin/sign-in");
  check("guessing is cut off, without locking out the owner", (await signIn("jenny", "a brand new password")).location?.includes("error=limited") && ownerStill.status === 200 && (await signIn("", "functional-test-password")).location === "/admin/today");
}
