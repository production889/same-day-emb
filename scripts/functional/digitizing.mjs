// Functional checks for the digitizing hub: orders made from jobs, what a digitizer can and can't reach,
// versions, changes, approval, reuse and the emails. Called by staff.mjs. Made-up customers only.
import { randomUUID } from "node:crypto";

import { sampleDst } from "./sample-dst.mjs";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

export async function runDigitizingChecks({ as, visitor, jenny, maria, addPerson, submit, choose, check, page, post, formOn, one, database, standIns }) {
  await database.query("DELETE FROM digitizing_orders");
  const text = async (response) => (await response.text()).replace(/<!-- -->/g, "");
  const orderPath = (id) => `/admin/digitizing/${id}`;
  const statusOf = async (id) => (await one("SELECT status FROM digitizing_orders WHERE id = $1", [id])).status;
  const files = (purpose, list, note) => {
    const form = new FormData();
    form.set("purpose", purpose);
    if (note) form.set("note", note);
    for (const [name, bytes] of list) form.append("files", new Blob([bytes]), name);
    return form;
  };
  const withBody = (form, body) => (form.set("body", body), form);

  // --- Digitizers ---------------------------------------------------------------------------------
  check("a digitizer needs an email", (await addPerson("Ana Digitizer", "ana", "digitizer")) === null && (await one("SELECT count(*)::int AS n FROM staff WHERE username = 'ana'")).n === 0);
  const add = async (name, username) => {
    const made = await submit("/admin/staff", "Add person", { name, username, role: "digitizer", email: `${username}@example.test` });
    return (await made.response.text()).match(/\/admin\/welcome\/([\w-]{20,100})/)?.[0] ?? null;
  };
  const anaIn = await choose(await add("Ana Digitizer", "ana"), "needles and bobbins");
  const ana = as(anaIn.cookie);
  const ben = as((await choose(await add("Ben Digitizer", "ben"), "bobbins and needles")).cookie);
  const anaId = (await one("SELECT id::text FROM staff WHERE username = 'ana'")).id;
  const benId = (await one("SELECT id::text FROM staff WHERE username = 'ben'")).id;
  check("a digitizer lands on their digitizing page", anaIn.location === "/admin/digitizing" && (await text(await ana.get("/admin/digitizing"))).includes("Nothing to do right now."));

  // --- An order comes from the job -------------------------------------------------------------------
  const quote = randomUUID();
  const repeat = randomUUID();
  await database.query(
    `INSERT INTO quotes (id, status, customer_name, company_name, customer_email, customer_phone, product, garment_color, quantity, decoration_method, placement, requested_date, garment_source, final_total, paid_at, amount_paid)
     VALUES ($1, 'paid', 'Pat Private', 'Sample Bakery', 'pat.private@example.test', '(909) 555-0177', 'polos', 'Navy', 24, 'embroidery', 'left chest', '2099-01-05', 'we-supply', 777.77, now(), 777.77)`,
    [quote],
  );
  await database.query("INSERT INTO quote_files (quote_id, file_name, kind, content_type, bytes) VALUES ($1, 'logo.png', 'logo', 'image/png', $2), ($1, 'mockup-1.png', 'mockup', 'image/png', $2)", [quote, PNG]);
  await Promise.all([page("/admin/digitizing"), page("/admin/digitizing")]);
  const orders = (await database.query("SELECT id::text, number::text, status, title, auto FROM digitizing_orders WHERE quote_id = $1", [quote])).rows;
  const order = orders[0];
  check("a paid embroidery job gets one order, named after the company", orders.length === 1 && order.status === "new" && order.title === "Sample Bakery logo", JSON.stringify(orders));
  const artwork = (await database.query("SELECT id::text, file_name FROM digitizing_files WHERE order_id = $1", [order.id])).rows;
  check("the customer's logo comes along, and the mockup doesn't", artwork.length === 1 && artwork[0].file_name === "logo.png");

  // --- Sending ---------------------------------------------------------------------------------------
  const saveForm = async (fields) => {
    const form = formOn(await page(orderPath(order.id)), "Design name");
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return form;
  };
  const early = await post(orderPath(order.id), await saveForm({ intent: "send", instructions: "Keep the small text readable" }));
  check("an order can't go out without a digitizer and a size, and keeps what was typed", early.headers.get("location")?.includes("error=missing") && (await statusOf(order.id)) === "new" && (await one("SELECT instructions FROM digitizing_orders WHERE id = $1", [order.id])).instructions === "Keep the small text readable", early.headers.get("location"));
  check("a digitizer can't open an order before it is sent", (await ana.get(orderPath(order.id))).status === 404);
  const emails = standIns.emails.length;
  const sentForm = await saveForm({ intent: "send", digitizerId: anaId, width: "3.5", height: "", due: "2099-01-02", instructions: "Keep the small text readable" });
  const sent = await post(orderPath(order.id), sentForm);
  const sentMail = standIns.emails.at(-1);
  check("sending moves the order and emails the digitizer", sent.headers.get("location")?.endsWith("notice=sent") && (await statusOf(order.id)) === "sent" && standIns.emails.length === emails + 1 && sentMail.to[0] === "ana@example.test" && sentMail.text.includes("3.5 in wide") && sentMail.text.includes(orderPath(order.id)), sent.headers.get("location"));
  const secrets = ["Pat Private", "pat.private", "555-0177", "777.77"];
  check("the email has no customer contact or price", !secrets.some((secret) => JSON.stringify(sentMail).includes(secret)));

  // --- What a digitizer can reach ------------------------------------------------------------------------
  const anaView = await text(await ana.get(orderPath(order.id)));
  check("the digitizer sees the job details and artwork, and nothing private", anaView.includes("Keep the small text readable") && anaView.includes("3.5 in wide") && anaView.includes(artwork[0].id) && ![...secrets, quote, "/admin/quotes"].some((secret) => anaView.includes(secret)));
  check("another digitizer can't open the order, its files or upload to it", (await ben.get(orderPath(order.id))).status === 404 && (await ben.get(`/admin/digitizing/files/${artwork[0].id}`)).status === 404 && (await ben.post(`${orderPath(order.id)}/upload`, files("design", [["x.dst", sampleDst()]]))).headers.get("location")?.includes("error=not-found") && (await statusOf(order.id)) === "sent");
  check("the digitizer can open the artwork; visitors and production staff can't", (await ana.get(`/admin/digitizing/files/${artwork[0].id}`)).status === 200 && (await visitor.get(`/admin/digitizing/files/${artwork[0].id}`)).status === 401 && (await jenny.get(`/admin/digitizing/files/${artwork[0].id}`)).status !== 200 && (await jenny.get("/admin/digitizing")).headers.get("location") === "/admin/inbox");
  const customer = await one("SELECT id::text FROM customers LIMIT 1");
  const invoice = await one("SELECT id::text FROM invoices LIMIT 1");
  const media = await one("SELECT id::text FROM sms_media LIMIT 1");
  const job = await one("SELECT id::text FROM jobs WHERE quote_id = $1", [quote]);
  const closed = ["/admin", "/admin/today", "/admin/today/settings", "/admin/floor", "/admin/inbox", `/admin/quotes/${quote}`, "/admin/invoices", `/admin/invoices/${invoice.id}`, `/admin/invoices/${invoice.id}/production`, "/admin/customers", `/admin/customers/${customer.id}`, "/admin/customers/import", "/admin/texts", "/admin/blanks", "/admin/pricing", "/admin/spend", "/admin/review", "/admin/staff", "/admin/digitizing/library", "/admin/digitizing/new"];
  const opened = (await Promise.all(closed.map(async (path) => ((await ana.get(path)).headers.get("location") === "/admin/digitizing" ? null : path)))).filter(Boolean);
  check("a digitizer is sent away from every other page", opened.length === 0, opened.join(", "));
  const routes = await Promise.all([ana.get(`/admin/texts/pictures/${media.id}`), ana.get(`/admin/floor/dst/${job.id}`), ana.get(`/admin/files/${quote}/logo.png`), ana.get("/admin/blanks/lookup?style=K500"), ana.post("/admin/attachments", new FormData()), ana.post("/admin/customers/import/plan", "{}")]);
  check("a digitizer can't fetch pictures, files or look-ups by address", routes.every((response) => response.status === 401 || response.status === 404), JSON.stringify(routes.map((response) => response.status)));
  const alerts = await (await ana.get("/admin/inbox/alerts")).json();
  check("a digitizer gets no conversation alerts, and can't be tagged or given a job", alerts.newest === null && alerts.unread === 0 && !(await page(`/admin/quotes/${quote}`)).includes("Ana Digitizer") && !(await page("/admin/texts?phone=%2B16265550155")).includes("Ana Digitizer"));

  // --- Big files -------------------------------------------------------------------------------------
  // Over Vercel's 4.5 MB for one response, so it has to be streamed. Put in directly: how staff attach it isn't tested here.
  const big = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024, "made up ")]);
  await database.query("INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes) VALUES ($1, 'quote', $2, 'big.png', 'image', 'image/png', $3, $4)", [randomUUID(), quote, big.length, big]);
  const tick = formOn(await page(orderPath(order.id)), "Add ticked files");
  const bigAttachment = await one("SELECT id::text FROM attachments WHERE owner_id = $1 AND file_name = 'big.png'", [quote]);
  tick.set("attachmentId", bigAttachment.id);
  await post(orderPath(order.id), tick);
  const bigFile = await one("SELECT id::text FROM digitizing_files WHERE order_id = $1 AND file_name = 'big.png'", [order.id]);
  const bigDownload = bigFile ? await ana.get(`/admin/digitizing/files/${bigFile.id}?download=1`) : null;
  check("the digitizer gets big artwork whole, and streamed", bigDownload?.status === 200 && bigDownload.headers.get("content-length") === null && Buffer.from(await bigDownload.arrayBuffer()).equals(big));
  const tooBig = await post(`${orderPath(order.id)}/upload`, files("artwork", [["a.png", Buffer.concat([PNG, Buffer.alloc(2.5 * 1024 * 1024)])], ["b.png", Buffer.concat([PNG, Buffer.alloc(2.5 * 1024 * 1024)])]]));
  check("an upload over 4 MB in all is refused with a reason", tooBig.headers.get("location")?.includes("error=too-big") && (await one("SELECT count(*)::int AS n FROM digitizing_files WHERE order_id = $1", [order.id])).n === 2, tooBig.headers.get("location"));
  await database.query("DELETE FROM digitizing_files WHERE id = $1", [bigFile?.id ?? null]);
  await database.query("DELETE FROM attachments WHERE id = $1", [bigAttachment.id]);

  // --- A design comes back -----------------------------------------------------------------------------
  const upload = `${orderPath(order.id)}/upload`;
  const noDst = await ana.post(upload, files("design", [["art.png", PNG]]));
  const badDst = await ana.post(upload, files("design", [["bad.dst", Buffer.from("LA:not really")]]));
  check("a version needs a DST that can be read", [noDst, badDst].every((response) => response.headers.get("location")?.includes("error=no-dst")) && (await statusOf(order.id)) === "sent");
  await ana.post(upload, files("artwork", [["sneaky.png", PNG]]));
  check("a digitizer can't change the artwork", (await one("SELECT count(*)::int AS n FROM digitizing_files WHERE order_id = $1 AND version IS NULL", [order.id])).n === 1);
  const first = await ana.post(upload, files("design", [["Bakery.dst", sampleDst(5, 3)], ["Bakery.emb", Buffer.from("made up")]], "First try"));
  const officeMail = standIns.emails.at(-1);
  check("a design goes to review and the office is emailed", first.headers.get("location")?.endsWith("notice=submitted") && (await statusOf(order.id)) === "review" && officeMail.to[0] === "owner@example.test" && officeMail.text.includes("First try"), first.headers.get("location"));
  const review = await text(await maria.get(orderPath(order.id)));
  const dst = await one("SELECT id::text FROM digitizing_files WHERE order_id = $1 AND version = 1 AND file_name LIKE '%.dst'", [order.id]);
  const drawing = await maria.get(`/admin/digitizing/files/${dst.id}/preview`);
  check("the office sees the stitch count, the size warning and a drawing", review.includes("21 stitches · 2 colors · 1.97 × 1.18 in") && review.includes("asked for 3.5 in") && drawing.headers.get("content-type")?.startsWith("image/svg+xml") && (await drawing.text()).includes("<path"));
  const digitized = async () => (await page(`/admin/quotes/${quote}`)).includes("DST attached in Files");
  check("the job still waits while the design is in review", !(await digitized()) && (await jenny.get(`/admin/floor/dst/${job.id}`)).status === 404);

  // --- The digitizer can't use the office's buttons; changes and a second version ---------------------------
  const approveForm = formOn(await page(orderPath(order.id)), "Approve version");
  await ana.post(orderPath(order.id), approveForm);
  check("a digitizer can't approve their own work by posting the form", (await statusOf(order.id)) === "review");
  const changes = await post(orderPath(order.id), withBody(formOn(await page(orderPath(order.id)), "Send back for changes"), "Make it 3.5 wide"));
  check("asking for changes emails the digitizer what to change", changes.headers.get("location")?.endsWith("notice=revision") && (await statusOf(order.id)) === "revision" && standIns.emails.at(-1).to[0] === "ana@example.test" && standIns.emails.at(-1).text.includes("Make it 3.5 wide"));
  await ana.post(orderPath(order.id), withBody(formOn(await (await ana.get(orderPath(order.id))).text(), "Add note"), "Is black thread fine?"));
  check("a digitizer's question reaches the office", standIns.emails.at(-1).to[0] === "owner@example.test" && standIns.emails.at(-1).text.includes("Is black thread fine?") && (await page(orderPath(order.id))).includes("Is black thread fine?"));
  await ana.post(upload, files("design", [["Bakery.dst", sampleDst(9, 4)]]));
  const stale = await post(orderPath(order.id), approveForm);
  check("approving an older version than the newest is refused", stale.headers.get("location")?.includes("error=newer-version") && (await statusOf(order.id)) === "review", stale.headers.get("location"));

  // --- Approval ---------------------------------------------------------------------------------------------
  const approved = await post(orderPath(order.id), formOn(await page(orderPath(order.id)), "Approve version"));
  const kept = (await database.query("SELECT id::text, file_name FROM attachments WHERE owner_type = 'quote' AND owner_id = $1", [quote])).rows;
  check("approving puts that version on the quote", approved.headers.get("location")?.endsWith("notice=approved") && (await statusOf(order.id)) === "approved" && kept.length === 1 && kept[0].file_name === "Bakery v2.dst", JSON.stringify(kept));
  check("both versions are still on the order", (await one("SELECT count(DISTINCT version)::int AS n FROM digitizing_files WHERE order_id = $1", [order.id])).n === 2);
  check("the job's logo now counts as digitized", (await digitized()) && (await jenny.get(`/admin/floor/dst/${job.id}`)).status === 200);
  check("a finished order takes no more designs from the digitizer", (await ana.post(upload, files("design", [["late.dst", sampleDst()]]))).headers.get("location")?.includes("error=not-allowed"));

  // --- Library and reuse --------------------------------------------------------------------------------------
  const library = await text(await maria.get("/admin/digitizing/library?q=sample+bakery"));
  check("the library finds the design by customer, with its facts", library.includes("Bakery v2.dst") && library.includes("35 stitches · 2 colors") && !(await page("/admin/digitizing/library?q=nobody-by-this-name")).includes("Bakery v2.dst"));
  check("the library's percent sign is just a character", !(await page("/admin/digitizing/library?q=%25")).includes("Bakery v2.dst"));
  check("a library drawing is for the office only", (await maria.get(`/admin/digitizing/library/${kept[0].id}/preview`)).status === 200 && (await ana.get(`/admin/digitizing/library/${kept[0].id}/preview`)).status === 401);
  await database.query("INSERT INTO quotes (id, status, customer_name, company_name, customer_email, product, quantity, decoration_method, requested_date, paid_at) VALUES ($1, 'paid', 'Pat Private', 'Sample Bakery', 'pat.private@example.test', 'caps', 12, 'embroidery', '2099-03-01', now())", [repeat]);
  await page("/admin/digitizing");
  const second = await one("SELECT id::text FROM digitizing_orders WHERE quote_id = $1", [repeat]);
  const reused = await post(orderPath(second.id), formOn(await page(orderPath(second.id)), "Use this design"));
  check("a repeat customer's logo is offered and can be used again", reused.headers.get("location")?.endsWith("notice=reused") && (await statusOf(second.id)) === "approved" && (await one("SELECT count(*)::int AS n FROM attachments WHERE owner_id = $1", [repeat])).n === 1, reused.headers.get("location"));

  // --- By hand, moving to someone else, cancelling ---------------------------------------------------------------
  const picked = await one("SELECT id::text FROM customers WHERE email IS NOT NULL LIMIT 1");
  const byHand = await post(`/admin/customers/${picked.id}`, formOn(await page(`/admin/customers/${picked.id}`), "New digitizing order"));
  const manual = byHand.headers.get("location")?.match(/\/admin\/digitizing\/([0-9a-f-]{36})/)?.[1];
  await post(`${orderPath(manual)}/upload`, files("artwork", [["art.png", PNG]]));
  const manualForm = async (extra) => {
    const form = formOn(await page(orderPath(manual)), "Design name");
    for (const [name, value] of Object.entries({ title: "Cap front", width: "4", instructions: "", ...extra })) form.set(name, value);
    return form;
  };
  await post(orderPath(manual), await manualForm({ intent: "send", digitizerId: anaId }));
  check("an order can be made by hand for a customer", (await statusOf(manual)) === "sent" && (await ana.get(orderPath(manual))).status === 200);
  await post(orderPath(manual), await manualForm({ intent: "save", digitizerId: benId }));
  check("moving an order to someone else closes it to the first and tells the second", (await ana.get(orderPath(manual))).status === 404 && (await ben.get(orderPath(manual))).status === 200 && standIns.emails.at(-1).to[0] === "ben@example.test");
  const cancelForm = formOn(await page(orderPath(manual)), "Cancel order");
  cancelForm.set("confirm", "yes");
  await post(orderPath(manual), cancelForm);
  check("cancelling closes the order to the digitizer and tells them", (await statusOf(manual)) === "cancelled" && (await ben.get(orderPath(manual))).status === 404 && standIns.emails.at(-1).subject.startsWith("Cancelled"));

  // A DST attached by hand takes the untouched order away.
  const attached = randomUUID();
  await database.query("INSERT INTO quotes (id, status, customer_name, product, quantity, decoration_method, paid_at) VALUES ($1, 'paid', 'Walk In', 'tees', 5, 'embroidery', now())", [attached]);
  await page("/admin/digitizing");
  const waiting = (await one("SELECT title FROM digitizing_orders WHERE quote_id = $1", [attached]))?.title;
  const own = files("", [["own.dst", sampleDst()]]);
  own.set("ownerType", "quote");
  own.set("ownerId", attached);
  await post("/admin/attachments", own);
  await page("/admin/digitizing");
  check("a DST attached by hand takes the untouched order away, and a person's name is never the title", waiting?.startsWith("Logo for job ") && (await one("SELECT count(*)::int AS n FROM digitizing_orders WHERE quote_id = $1", [attached])).n === 0, String(waiting));

  // Leave nothing behind for later checks that count quotes.
  const made = [quote, repeat, attached];
  await database.query("DELETE FROM digitizing_orders");
  await database.query("DELETE FROM attachments WHERE owner_type = 'quote' AND owner_id = ANY($1::uuid[])", [made]);
  await database.query("DELETE FROM quotes WHERE id = ANY($1::uuid[])", [made]);
  await database.query("DELETE FROM staff WHERE username IN ('ana', 'ben')");
}
