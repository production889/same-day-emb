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
  check("without JavaScript, an upload over 4 MB in all is refused with a reason", tooBig.headers.get("location")?.includes("error=plain-too-big") && (await one("SELECT count(*)::int AS n FROM digitizing_files WHERE order_id = $1", [order.id])).n === 2, tooBig.headers.get("location"));
  await database.query("DELETE FROM digitizing_files WHERE id = $1", [bigFile?.id ?? null]);
  await database.query("DELETE FROM attachments WHERE id = $1", [bigAttachment.id]);

  // --- Large artwork and photos, sent in parts --------------------------------------------------------------
  // The page sends each file in 3 MB parts, because Vercel refuses a request over 4.5 MB. The local site has
  // no such limit, so these checks send the parts the same way. A sample has no quote or customer to put big
  // artwork on first, so it is the case that needs this.
  const PART = 3 * 1024 * 1024;
  const MB = 1024 * 1024;
  const madeUp = (size, start, seed) => {
    const bytes = Buffer.alloc(size);
    for (let index = 0; index < size; index += 1) bytes[index] = (index * seed + (index >> 11)) & 255;
    Buffer.from(start).copy(bytes);
    return bytes;
  };
  const iphoneJpeg = madeUp(9 * MB + 12_345, [0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10, 0x45, 0x78, 0x69, 0x66], 31);
  const iphoneHeic = madeUp(6 * MB + 777, [0, 0, 0, 0x18, ...Buffer.from("ftypheic"), 0, 0, 0, 0, ...Buffer.from("mif1heic")], 17);
  const runSheet = madeUp(5 * MB + 3, [...Buffer.from("%PDF-1.7\n")], 13);
  const json = { "content-type": "application/json" };
  const startOne = (who, orderId, purpose, fileName, size, headers = {}) => who.send("POST", `${orderPath(orderId)}/uploads`, JSON.stringify({ purpose, fileName, size }), { ...json, ...headers });
  const putPart = (who, orderId, uploadId, part, bytes, headers = {}) => who.send("PUT", `${orderPath(orderId)}/uploads/${uploadId}?part=${part}`, bytes, headers);
  const done = (who, orderId, purpose, ids, extra = {}) => who.send("POST", `${orderPath(orderId)}/uploads/done`, JSON.stringify({ purpose, ids, ...extra }), json);
  /** Sends every file in parts as the page does, and gives the upload ids to finish with. */
  const sendInParts = async (who, orderId, purpose, list, skip = () => false) => {
    const ids = [];
    for (const [name, bytes] of list) {
      const started = await startOne(who, orderId, purpose, name, bytes.length);
      if (started.status !== 200) throw new Error(`start ${name}: ${started.status} ${await started.text()}`);
      const { id } = await started.json();
      for (let part = 0; part * PART < bytes.length; part += 1) {
        if (skip(name, part)) continue;
        const sent = await putPart(who, orderId, id, part, bytes.subarray(part * PART, (part + 1) * PART));
        if (sent.status !== 200) throw new Error(`part ${part} of ${name}: ${sent.status}`);
      }
      ids.push(id);
    }
    return ids;
  };
  const leftOver = async () => (await one("SELECT (SELECT count(*) FROM digitizing_uploads)::int + (SELECT count(*) FROM digitizing_upload_parts)::int AS n")).n;

  const sampleForm = formOn(await page("/admin/digitizing/new"), "Start sample order");
  sampleForm.set("title", "Sample cap front");
  const sample = (await post("/admin/digitizing/new", sampleForm)).headers.get("location")?.match(/\/admin\/digitizing\/([0-9a-f-]{36})/)?.[1];
  const artworkCount = async (orderId = sample) => (await one("SELECT count(*)::int AS n FROM digitizing_files WHERE order_id = $1 AND version IS NULL", [orderId])).n;
  check("the order page states the upload limits", (await text(await maria.get(orderPath(sample)))).includes("Up to 10 files, 25 MB each and 100 MB in all."));

  const photoIds = await sendInParts(maria, sample, "artwork", [["IMG_4501.JPG", iphoneJpeg], ["IMG_4502.HEIC", iphoneHeic], ["logo.png", PNG]]);
  const photosDone = await done(maria, sample, "artwork", photoIds);
  const photoRows = (await database.query("SELECT id::text, file_name, kind, content_type, size FROM digitizing_files WHERE order_id = $1 ORDER BY file_name", [sample])).rows;
  check(
    "the office adds a 9 MB iPhone JPEG, a 6 MB iPhone HEIC and a PNG to a sample in one go",
    photosDone.status === 200 && (await photosDone.json()).location === `${orderPath(sample)}?notice=artwork` && photoRows.length === 3 &&
      photoRows.map((row) => `${row.file_name}:${row.content_type}:${row.size}`).join() === `IMG_4501.JPG:image/jpeg:${iphoneJpeg.length},IMG_4502.HEIC:image/heic:${iphoneHeic.length},logo.png:image/png:${PNG.length}`,
    JSON.stringify(photoRows),
  );
  const fileId = (name) => photoRows.find((row) => row.file_name === name)?.id;
  const jpegOpen = await maria.get(`/admin/digitizing/files/${fileId("IMG_4501.JPG")}`);
  check("the JPEG comes back byte for byte, streamed, and opens in the page", jpegOpen.status === 200 && jpegOpen.headers.get("content-length") === null && jpegOpen.headers.get("content-disposition")?.startsWith("inline") && Buffer.from(await jpegOpen.arrayBuffer()).equals(iphoneJpeg));
  const heicOpen = await maria.get(`/admin/digitizing/files/${fileId("IMG_4502.HEIC")}`);
  check("the HEIC comes back byte for byte, as a download, not converted", heicOpen.status === 200 && heicOpen.headers.get("content-type") === "image/heic" && heicOpen.headers.get("content-disposition")?.startsWith("attachment") && Buffer.from(await heicOpen.arrayBuffer()).equals(iphoneHeic));
  const samplePage = await text(await maria.get(orderPath(sample)));
  check("the page shows the JPEG and PNG as pictures, and the HEIC as a file to download", samplePage.includes(`src="/admin/digitizing/files/${fileId("IMG_4501.JPG")}"`) && !samplePage.includes(`src="/admin/digitizing/files/${fileId("IMG_4502.HEIC")}"`) && samplePage.includes("IMG_4502.HEIC"));
  check("finishing again after a lost answer adds nothing twice, and nothing is left over", (await done(maria, sample, "artwork", photoIds)).status === 200 && (await artworkCount()) === 3 && (await leftOver()) === 0);

  // Who may send what.
  const anyOne = async (who, headers) => (await startOne(who, sample, "artwork", "a.png", 10, headers)).status;
  check("starting an upload needs sign-in, the office, and this site's own page", (await anyOne(visitor)) === 401 && (await anyOne(jenny)) === 403 && (await anyOne(maria, { origin: "https://elsewhere.example" })) === 403 && (await anyOne(maria, { origin: "" })) === 403);
  check("a digitizer can't upload to an order not sent to them", (await anyOne(ana)) === 404 && (await anyOne(ben)) === 404);
  check("a digitizer can't add artwork to their own order", (await startOne(ana, order.id, "artwork", "a.png", 10)).status === 409);
  const [heldId] = await sendInParts(maria, sample, "artwork", [["held.png", PNG]]);
  check(
    "an upload can only be sent to and finished on its own order, by whoever started it",
    (await putPart(maria, order.id, heldId, 0, PNG)).status === 404 && (await done(maria, order.id, "artwork", [heldId])).status === 404 &&
      (await putPart(ben, sample, heldId, 0, PNG)).status === 404 && (await done(ben, sample, "artwork", [heldId])).status === 404 &&
      (await putPart(visitor, sample, heldId, 0, PNG)).status === 401 && (await done(visitor, sample, "artwork", [heldId])).status === 401 &&
      (await done(maria, sample, "design", [heldId])).status === 409 && (await artworkCount()) === 3,
  );
  await database.query("DELETE FROM digitizing_uploads WHERE id = $1", [heldId]);

  // What is refused, and that nothing of a refused upload is kept.
  const refused = async (response, words) => response.status >= 400 && (await response.json()).error?.includes(words);
  check("a file over 25 MB, or of another type, is refused before it is sent", (await refused(await startOne(maria, sample, "artwork", "huge.jpg", 25 * MB + 1), "over 25 MB")) && (await refused(await startOne(maria, sample, "artwork", "run.exe", 5), "isn't allowed")));
  check("an iPhone photo can be artwork but not part of a design", (await startOne(ana, order.id, "design", "IMG_1.heic", 5)).status === 400);
  const eleven = Array.from({ length: 11 }, () => randomUUID());
  check("more than 10 files at a time are refused", await refused(await done(maria, sample, "artwork", eleven), "Up to 10 files"));
  const fiveBig = [];
  for (let index = 0; index < 5; index += 1) fiveBig.push((await (await startOne(maria, sample, "artwork", `big-${index}.jpg`, 25 * MB)).json()).id);
  check("more than 100 MB in one upload is refused, and cleared", (await refused(await done(maria, sample, "artwork", fiveBig), "over 100 MB together")) && (await leftOver()) === 0 && (await artworkCount()) === 3);
  const [shortId] = await sendInParts(maria, sample, "artwork", [["short.jpg", iphoneJpeg]], (_, part) => part === 1);
  check("a part of the wrong size or place is refused", (await putPart(maria, sample, shortId, 1, iphoneJpeg.subarray(0, 100))).status === 400 && (await putPart(maria, sample, shortId, 9, iphoneJpeg.subarray(0, 100))).status === 400);
  const short = await done(maria, sample, "artwork", [shortId]);
  check("a file with a part missing isn't added, and says which file", short.status === 409 && (await short.json()).error.startsWith("short.jpg:") && (await artworkCount()) === 3);
  await putPart(maria, sample, shortId, 1, iphoneJpeg.subarray(PART, 2 * PART));
  check("once the missing part is sent, the file is added whole", (await done(maria, sample, "artwork", [shortId])).status === 200 && Buffer.from(await (await maria.get(`/admin/digitizing/files/${shortId}?download=1`)).arrayBuffer()).equals(iphoneJpeg));
  const mixed = await sendInParts(maria, sample, "artwork", [["good.png", PNG], ["fake.heic", iphoneJpeg.subarray(0, 4 * MB)]]);
  check("a renamed file stops the whole upload: nothing of it is added, and it says which file", (await refused(await done(maria, sample, "artwork", mixed), "fake.heic: That file type")) && (await artworkCount()) === 4 && (await leftOver()) === 0);

  // The digitizer gets the artwork and sends a design with a big run sheet.
  const sendSample = formOn(await page(orderPath(sample)), "Design name");
  for (const [name, value] of Object.entries({ intent: "send", digitizerId: anaId, width: "4", title: "Sample cap front" })) sendSample.set(name, value);
  await post(orderPath(sample), sendSample);
  const anaHeic = await ana.get(`/admin/digitizing/files/${fileId("IMG_4502.HEIC")}?download=1`);
  check("the digitizer downloads the iPhone photo as it was taken", (await statusOf(sample)) === "sent" && Buffer.from(await anaHeic.arrayBuffer()).equals(iphoneHeic));
  check("a design in parts needs a DST that can be read", (await refused(await done(ana, sample, "design", await sendInParts(ana, sample, "design", [["sheet.pdf", runSheet]])), "Add a DST")) && (await refused(await done(ana, sample, "design", await sendInParts(ana, sample, "design", [["bad.dst", Buffer.from("LA:not really")]])), "bad.dst: Add a DST")) && (await statusOf(sample)) === "sent" && (await leftOver()) === 0);
  const mailsBefore = standIns.emails.length;
  const versionDone = await done(ana, sample, "design", await sendInParts(ana, sample, "design", [["Cap.dst", sampleDst(5, 3)], ["Cap run sheet.pdf", runSheet]]), { note: "Big run sheet attached" });
  const versionRows = (await database.query("SELECT id::text, file_name, size FROM digitizing_files WHERE order_id = $1 AND version = 1 ORDER BY file_name", [sample])).rows;
  check(
    "the digitizer sends a version with a 5 MB run sheet in parts; it goes to review and the office is emailed",
    versionDone.status === 200 && (await versionDone.json()).location === `${orderPath(sample)}?notice=submitted` && (await statusOf(sample)) === "review" && versionRows.length === 2 &&
      standIns.emails.length === mailsBefore + 1 && standIns.emails.at(-1).text.includes("Big run sheet attached"),
    JSON.stringify(versionRows),
  );
  const sheet = await maria.get(`/admin/digitizing/files/${versionRows.find((row) => row.file_name.endsWith(".pdf"))?.id}`);
  check("the office downloads the run sheet whole", Buffer.from(await sheet.arrayBuffer()).equals(runSheet) && sheet.headers.get("content-disposition")?.startsWith("attachment"));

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
  check("the library finds the design by customer, with its facts", library.includes("Bakery v2") && library.includes("35 stitches · 2 colors") && !(await page("/admin/digitizing/library?q=nobody-by-this-name")).includes("Bakery v2"));
  // A design is the files of one name on one owner: an EMB sits with its DST, which gives the drawing.
  await database.query("INSERT INTO attachments (id, owner_type, owner_id, file_name, kind, content_type, size, bytes) VALUES ($1, 'quote', $2, 'Bakery v2 .EMB', 'embroidery', 'application/octet-stream', 4, '\\x00010203'), ($3, 'quote', $2, 'Lonely.EMB', 'embroidery', 'application/octet-stream', 4, '\\x00010203')", [randomUUID(), quote, randomUUID()]);
  const cardOf = (html, href) => html.split("<li").find((card) => card.includes(`href="${href}"`)) ?? "";
  const designPath = `/admin/digitizing/library/${kept[0].id}`;
  const twinned = await text(await maria.get("/admin/digitizing/library?q=sample+bakery"));
  const bakeryCard = cardOf(twinned, designPath);
  const lonelyId = (await one("SELECT id::text FROM attachments WHERE file_name = 'Lonely.EMB'")).id;
  const lonelyCard = cardOf(await text(await maria.get("/admin/digitizing/library?q=lonely")), `/admin/digitizing/library/${lonelyId}`);
  check(
    "an EMB and its DST of the same name are one design card that opens, with the DST's drawing; an EMB alone says to add the DST",
    bakeryCard.includes(`/admin/digitizing/library/${kept[0].id}/preview`) && bakeryCard.includes(">DST<") && bakeryCard.includes(">EMB<") && bakeryCard.includes("35 stitches · 2 colors") && (twinned.match(/Bakery v2/g) ?? []).length >= 1 && !twinned.includes("Bakery v2 .EMB") && !lonelyCard.includes("/preview") && lonelyCard.includes("No drawing yet"),
  );
  const designHtml = await text(await maria.get(designPath));
  const lonelyPage = await text(await maria.get(`/admin/digitizing/library/${lonelyId}`));
  check(
    "the design page lists its files with downloads, and an EMB alone explains why it has no drawing",
    designHtml.includes("Bakery v2.dst") && designHtml.includes("Bakery v2 .EMB") && designHtml.includes("Add files to this design") && designHtml.includes("?download=1") && lonelyPage.includes("add the DST below") && (await maria.get(`/admin/digitizing/library/${randomUUID()}`)).status === 404 && (await ana.get(designPath)).status !== 200,
  );
  // Filters and sorting, from the DST's facts. The Bakery DST is 35 stitches and 50 mm (about 2 in) wide.
  const listed = async (query) => text(await maria.get(`/admin/digitizing/library?${query}`));
  check(
    "the library filters by stitch count and size, and leaves out designs with no DST",
    (await listed("stitches=under-5k")).includes(designPath) && !(await listed("stitches=over-10k")).includes(designPath) && (await listed("size=small")).includes(designPath) && !(await listed("size=large")).includes(designPath) && !(await listed("stitches=under-5k&q=lonely")).includes("Lonely"),
  );
  const positions = (html) => [html.indexOf(`href="${designPath}"`), html.indexOf(`href="/admin/digitizing/library/${lonelyId}"`)];
  const [az, za] = [positions(await listed("sort=a-z&q=sample+bakery")), positions(await listed("sort=z-a&q=sample+bakery"))];
  check("the library sorts A–Z and Z–A", az[0] > -1 && az[1] > -1 && az[0] < az[1] && za[0] > za[1], JSON.stringify([az, za]));
  check("an unknown sort or filter is the default view", (await maria.get("/admin/digitizing/library?sort=biggest&size=huge")).status === 200);
  // Editing: a new name goes on every file, keeping each extension; a design on a quote stays with the quote.
  const renameForm = formOn(designHtml, "Save name");
  renameForm.set("name", "Bakery round");
  const renamed = await post(designPath, renameForm);
  const names = (await database.query("SELECT file_name FROM attachments WHERE owner_id = $1 AND kind = 'embroidery' ORDER BY file_name", [quote])).rows.map((row) => row.file_name);
  check("renaming a design renames each of its files and keeps their extensions", renamed.headers.get("location")?.endsWith("notice=renamed") && names.includes("Bakery round.dst") && names.includes("Bakery round.EMB") && names.includes("Lonely.EMB"), JSON.stringify(names));
  check("a design on a quote can't be moved to another customer", !designHtml.includes("Save customer") && designHtml.includes("stays with that job"));
  const removeForm = formOn(lonelyPage, `name="fileId" value="${lonelyId}"`);
  const removeNoTick = await post(`/admin/digitizing/library/${lonelyId}`, removeForm);
  removeForm.set("confirm", "yes");
  const removedLonely = await post(`/admin/digitizing/library/${lonelyId}`, removeForm);
  check(
    "removing a design's file needs Sure ticked; the last file gone, it goes back to the library",
    removeNoTick.headers.get("location")?.endsWith("error=confirm") && removedLonely.headers.get("location")?.endsWith("/admin/digitizing/library?notice=removed") && (await one("SELECT count(*)::int AS n FROM attachments WHERE id = $1", [lonelyId])).n === 0,
  );
  check("the library's percent sign is just a character", !(await page("/admin/digitizing/library?q=%25")).includes(designPath));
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
