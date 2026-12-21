// Functional checks for jobs, the Today page and the production floor. Called by staff.mjs with the owner's
// helpers, a production login (Jenny) and a front-office login (Maria). Made-up customers only.
import { randomUUID } from "node:crypto";

export async function runProductionChecks({ visitor, jenny, maria, addPerson, check, page, post, formOn, one, database }) {
  await database.query("DELETE FROM jobs; DELETE FROM production_settings");
  /** The form on `html` that contains every marker, as a browser would post it. */
  const formWith = (html, ...markers) => {
    const form = html.split("<form").slice(1).map((part) => part.split("</form>")[0]).find((part) => markers.every((marker) => part.includes(marker)));
    return form === undefined ? null : formOn(`<form${form}</form>`, markers[0]);
  };

  // A production login whose first name is Javier is suggested for embroidery while no one is set.
  await addPerson("Javier Example", "javier.example", "production");
  const javier = await one("SELECT id FROM staff WHERE username = 'javier.example'");
  const jennyRow = await one("SELECT id FROM staff WHERE username = 'jenny'");

  const embroidery = randomUUID();
  const dtf = randomUUID();
  const later = randomUUID();
  await database.query(
    `INSERT INTO quotes (id, status, customer_name, customer_email, product, garment_color, quantity, decoration_method, placement, requested_date, garment_source, final_total, paid_at, amount_paid)
     VALUES ($1, 'paid', 'Sample Bakery', 'bakery@example.test', 'polos', 'Navy', 24, 'embroidery', 'left chest', '2026-01-05', 'we-supply', 777.77, now(), 777.77),
            ($2, 'approved', 'Example Gym', 'gym@example.test', 'hoodies', 'Black', 12, 'dtf', 'back', '2099-01-10', 'customer-supplied', 555.55, NULL, NULL)`,
    [embroidery, dtf],
  );

  const today = await page("/admin/today");
  const jobs = (await database.query("SELECT quote_id::text, department, assignee_id::text, confirmed_at FROM jobs ORDER BY department")).rows;
  const embroideryJob = jobs.find((job) => job.quote_id === embroidery);
  const dtfJob = jobs.find((job) => job.quote_id === dtf);
  check("approved and paid quotes become jobs, unconfirmed", embroideryJob !== undefined && dtfJob !== undefined && jobs.every((job) => job.confirmed_at === null), JSON.stringify(jobs));
  check("the department follows the decoration method, and embroidery suggests Javier", embroideryJob?.department === "embroidery" && embroideryJob.assignee_id === javier.id && dtfJob?.department === "dtf" && dtfJob.assignee_id === null);
  check("Today shows the counts, Due next and what needs the office", ["Quotes out", "Open jobs", "Overdue", "Ready to run", "Waiting", "Due next", "Needs you", "Confirm department and person", "Sample Bakery"].every((text) => today.includes(text)));
  check("the sidebar starts with Today and links the floor", today.includes('href="/admin/today"') && today.includes('href="/admin/floor"'));
  const dueTable = async (path) => (await page(path)).split("<table")[1]?.split("</table>")[0] ?? "";
  check("a department filter narrows Due next", !(await dueTable("/admin/today?dept=dtf")).includes("Sample Bakery") && (await dueTable("/admin/today?dept=embroidery")).includes("Sample Bakery"));

  // Production staff: the floor, never Today, the settings or a price.
  const jennyToday = await jenny.get("/admin/today");
  check("production staff are sent away from Today and the settings", jennyToday.headers.get("location") === "/admin/inbox" && (await jenny.get("/admin/today/settings")).headers.get("location") === "/admin/inbox");
  const jennyFloor = await jenny.get("/admin/floor?person=all");
  const jennyFloorHtml = await jennyFloor.text();
  check("production staff can open the floor, with no prices on it", jennyFloor.status === 200 && jennyFloorHtml.includes("Sample Bakery") && !jennyFloorHtml.includes("777.77") && !jennyFloorHtml.includes("555.55"));
  check("production staff see their own board by default", (await (await jenny.get("/admin/floor")).text()).includes("Jenny’s board"));
  check("the floor needs a sign-in", (await visitor.get("/admin/floor")).headers.get("location") === "/admin/sign-in");

  // Confirm with one click, from the quote page.
  const quotePath = `/admin/quotes/${embroidery}`;
  const quoteHtml = await page(quotePath);
  check("the quote page shows the job, its suggestion and the checklist", quoteHtml.includes('id="production"') && quoteHtml.includes("Ready to run when all of these are done") && quoteHtml.includes("Suggested from the quote"));
  const confirmForm = formWith(quoteHtml, 'name="department"');
  const jennyConfirm = await jenny.post(quotePath, confirmForm);
  check("production staff can't confirm a job by posting the form", (await one("SELECT confirmed_at FROM jobs WHERE quote_id = $1", [embroidery])).confirmed_at === null, String(jennyConfirm.status));
  const confirmed = await post(quotePath, confirmForm);
  const confirmedRow = await one("SELECT department, assignee_id::text, confirmed_at, confirmed_by FROM jobs WHERE quote_id = $1", [embroidery]);
  check("one click confirms the suggested department and person", confirmed.headers.get("location")?.includes("job=confirmed") && confirmedRow.confirmed_at !== null && confirmedRow.assignee_id === javier.id && confirmedRow.confirmed_by === "owner", JSON.stringify(confirmedRow));

  // Not ready yet: start is refused.
  const jobId = (await one("SELECT id::text FROM jobs WHERE quote_id = $1", [embroidery])).id;
  const waitingFloor = await page("/admin/floor?person=all");
  check("a job that isn't ready waits, and says on what", waitingFloor.includes("Garments not ordered yet") && waitingFloor.includes("Logo at the digitizer") && waitingFloor.includes("hasn&#x27;t approved the proof") && !formWith(waitingFloor, jobId, "Start job"));

  // Mark the checks by hand, and attach a DST.
  const mark = async (marker) => post(quotePath, formWith(await page(quotePath), 'name="mark"', marker));
  await mark("Mark ordered");
  check("marking garments ordered moves the reason on", (await page("/admin/floor?person=all")).includes("Garments ordered, not in yet"));
  await mark("Mark received");
  await mark("Mark approved");
  const upload = new FormData();
  upload.set("ownerType", "quote");
  upload.set("ownerId", embroidery);
  upload.append("files", new Blob([Buffer.from([0x4c, 0x41, 0x3a, 0x20])]), "Sample left chest.dst");
  await post("/admin/attachments", upload);
  const readyFloor = await page("/admin/floor?person=all");
  check("with all four checks done, the job is ready to run, with its DST", formWith(readyFloor, jobId, "Start job") !== null && readyFloor.includes(`/admin/floor/dst/${jobId}`));
  check("the DST downloads for production staff and not for visitors", (await jenny.get(`/admin/floor/dst/${jobId}`)).status === 200 && (await visitor.get(`/admin/floor/dst/${jobId}`)).status === 401);

  // Start and Done. Jenny can't work Javier's job; the office can.
  const startForm = formWith(readyFloor, jobId, "Start job");
  const jennyStart = await jenny.post("/admin/floor?person=all", startForm);
  check("production staff can't start someone else's job", jennyStart.headers.get("location")?.includes("notice=not-yours") && (await one("SELECT started_at FROM jobs WHERE id = $1", [jobId])).started_at === null, jennyStart.headers.get("location"));
  const started = await post("/admin/floor?person=all", startForm);
  check("Start records the start", started.headers.get("location")?.includes("notice=started") && (await one("SELECT started_at FROM jobs WHERE id = $1", [jobId])).started_at !== null, started.headers.get("location"));
  const runningFloor = await page("/admin/floor?person=all");
  const done = await post("/admin/floor?person=all", formWith(runningFloor, jobId, "Done"));
  const doneRow = await one("SELECT done_at, done_by FROM jobs WHERE id = $1", [jobId]);
  check("Done finishes the job and counts it for today", done.headers.get("location")?.includes("notice=done") && doneRow.done_at !== null && doneRow.done_by === "owner" && (await page("/admin/floor?person=all")).replace(/<!-- -->/g, "").includes("Done today · 1"));
  check("a finished job's checks can't be changed", !(await page(quotePath)).includes("Mark approved") && !(await page(quotePath)).includes('name="department"'));

  // Settings: the owner only. A DTF default person applies to new jobs.
  check("the front office can't open the production settings", (await maria.get("/admin/today/settings")).headers.get("location") === "/admin");
  const settingsForm = formWith(await page("/admin/today/settings"), "Save settings");
  settingsForm.set("dtfPersonId", jennyRow.id);
  settingsForm.set("embroideryProofRequired", "no");
  const saved = await post("/admin/today/settings", settingsForm);
  check("the owner can save production settings", saved.headers.get("location")?.includes("saved=yes") && (await one("SELECT value FROM production_settings WHERE key = 'dtf_person_id'")).value === jennyRow.id);
  await database.query(
    `INSERT INTO quotes (id, status, customer_name, product, quantity, decoration_method, requested_date) VALUES ($1, 'approved', 'Example Club', 'tees', 30, 'dtf', '2099-02-01')`,
    [later],
  );
  await page("/admin/today");
  check("a new DTF job suggests the DTF default person", (await one("SELECT assignee_id::text FROM jobs WHERE quote_id = $1", [later])).assignee_id === jennyRow.id);

  // Leave nothing behind for later checks that count quotes.
  await database.query("DELETE FROM attachments WHERE owner_type = 'quote' AND owner_id = ANY($1::uuid[])", [[embroidery, dtf, later]]);
  await database.query("DELETE FROM quotes WHERE id = ANY($1::uuid[])", [[embroidery, dtf, later]]);
  await database.query("DELETE FROM staff WHERE username = 'javier.example'");
}
