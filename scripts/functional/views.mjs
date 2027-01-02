// Functional checks for the back office look each person chooses (standard or DecoNetwork-style). Called by
// staff.mjs with the owner's helpers, a production login (Jenny), a front-office login (Maria) and signIn.
// Only this run's made-up rows are used.

export async function runViewChecks({ jenny, maria, signIn, check, page, post, formOn, one, database }) {
  await database.query("DELETE FROM view_preferences; DELETE FROM nav_preferences");
  const isDeco = (html) => html.includes('class="deco-view');
  const rows = async () => (await database.query("SELECT person, view FROM view_preferences ORDER BY person")).rows;
  const switchTo = (view) => `name="view" value="${view}"`;

  // Everyone starts on the current view, and nothing is stored for them.
  const ownerToday = await page("/admin/today");
  const mariaQuotes = await (await maria.get("/admin")).text();
  const jennyInbox = await (await jenny.get("/admin/inbox")).text();
  check("the current view is the default for every role", !isDeco(ownerToday) && !isDeco(mariaQuotes) && !isDeco(jennyInbox) && (await rows()).length === 0);
  check("the current view offers a switch to the DecoNetwork-style view", ownerToday.includes("Switch to DecoNetwork-style view") && formOn(ownerToday, switchTo("deco")) !== null);

  // The owner switches; only the owner's view changes.
  await post("/admin/today", formOn(ownerToday, switchTo("deco")));
  const decoToday = await page("/admin/today");
  check("switching shows the owner the DecoNetwork-style frame and dashboard", isDeco(decoToday) && decoToday.includes("Current quotes") && decoToday.includes("Sales &amp; Service") && decoToday.includes("Switch to Same Day OS view"));
  check("the choice is stored for the owner only", JSON.stringify(await rows()) === JSON.stringify([{ person: "owner", view: "deco" }]));
  check("another person's view is not changed", !isDeco(await (await maria.get("/admin")).text()) && !isDeco(await (await jenny.get("/admin/inbox")).text()));
  const fresh = await signIn("", "functional-test-password");
  check("the choice is kept in a new session (another device)", fresh.cookie !== "" && isDeco(await (await fetch(new URL("/admin/today", fresh.origin), { headers: { cookie: fresh.cookie } })).text()));

  // The same items and counts in both views, and the person's own order within each group.
  const sections = (html) => [...html.matchAll(/class="deco-nav-link"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*class="deco-nav-link"/g)].map((match) => match[1] ?? match[2]);
  const decoLinks = sections(decoToday).filter((href) => href !== "/admin/menu");
  for (const href of ["/admin/today", "/admin", "/admin/invoices", "/admin/customers", "/admin/floor", "/admin/digitizing", "/admin/inventory", "/admin/staff", "/admin/spend", "/admin/review"]) {
    if (!decoLinks.includes(href)) check(`the DecoNetwork-style sidebar has ${href}`, false, decoLinks.join(" "));
  }
  check("the DecoNetwork-style sidebar has the owner's sections and Arrange menu", decoLinks.length >= 10 && sections(decoToday).includes("/admin/menu"), decoLinks.join(" "));
  await database.query("INSERT INTO nav_preferences (person, sections) VALUES ('owner', $1::jsonb)", [JSON.stringify(["invoices", "customers", "today", "quotes"])]);
  const ordered = sections(await page("/admin/today"));
  check("the person's own order is kept inside a group", ordered.indexOf("/admin/invoices") < ordered.indexOf("/admin/today") && ordered.indexOf("/admin/today") < ordered.indexOf("/admin"), ordered.join(" "));
  await database.query("DELETE FROM nav_preferences");

  // Pages laid out after Business Hub keep their own controls and data.
  const quotes = await page("/admin?status=awaiting-approval");
  check("Quotes: status tabs, filter row and the same search fields", isDeco(quotes) && quotes.includes('class="deco-table') && quotes.includes('name="q"') && quotes.includes('name="due"') && quotes.includes('name="sort"') && quotes.includes('href="/admin?status=paid"'));
  const searched = await page("/admin?status=awaiting-approval&q=zzzz-no-such-customer");
  check("Quotes: the search still filters", searched.includes("No quotes match these filters."));
  const customers = await page("/admin/customers");
  const someone = await one("SELECT id::text, name FROM customers WHERE name IS NOT NULL ORDER BY name LIMIT 1");
  check("Customers: table, filter row and the import action", customers.includes("Customer actions") && customers.includes('href="/admin/customers/import"') && (someone === undefined || customers.includes(`/admin/customers/${someone.id}`)));
  if (someone) check("Customers: the filter finds a customer and hides the rest", (await page(`/admin/customers?q=${encodeURIComponent(someone.name)}`)).includes(`/admin/customers/${someone.id}`) && !(await page("/admin/customers?q=zzzz-nobody")).includes(`/admin/customers/${someone.id}`));
  const invoices = await page("/admin/invoices");
  check("Invoices: laid out like Orders but still called invoices, with Create invoice and Deleted invoices", invoices.includes("Invoice actions") && invoices.includes("Create invoice") && invoices.includes("/admin/invoices?deleted=1") && /INV\d/.test(invoices) && !invoices.includes(">Orders<"));
  const beforeCount = (await one("SELECT count(*)::int AS n FROM invoices")).n;
  await post("/admin/invoices", formOn(invoices, "Create invoice"));
  check("Invoices: Create invoice still makes a draft", (await one("SELECT count(*)::int AS n FROM invoices")).n === beforeCount + 1);
  const digitizing = await page("/admin/digitizing?tab=all");
  check("Digitizing: tabs, table and its actions", digitizing.includes("Digitizing actions") && digitizing.includes('href="/admin/digitizing/new"') && digitizing.includes('href="/admin/digitizing?tab=review"'));
  const floor = await page("/admin/floor?tab=all");
  check("Production floor: shown in the frame with its filters", isDeco(floor) && floor.includes("Production assign") && floor.includes('name="person"') && floor.includes('name="dept"'));
  const inventory = await page("/admin/inventory");
  const item = await one("SELECT id::text, qty FROM inventory_items WHERE removed_at IS NULL ORDER BY category LIMIT 1").catch(() => undefined);
  check("Inventory: tabs, table, add form and actions", inventory.includes("Inventory actions") && inventory.includes("Add row") && inventory.includes("Current inventory"));
  if (item) {
    const countForm = inventory.split("<form").slice(1).map((part) => part.split("</form>")[0]).find((part) => part.includes(item.id) && part.includes('name="qty"'));
    const fields = countForm ? formOn(`<form${countForm}</form>`, 'name="qty"') : null;
    fields?.set("qty", String(item.qty + 5));
    if (fields) await post("/admin/inventory", fields);
    check("Inventory: the count box still saves a count", fields !== null && (await one("SELECT qty FROM inventory_items WHERE id = $1", [item.id])).qty === item.qty + 5);
    if (fields) {
      fields.set("qty", String(item.qty));
      await post("/admin/inventory", fields);
    }
  }

  // Maria picks the DecoNetwork-style view too; the owner goes back. Each keeps their own.
  await maria.post("/admin", formOn(mariaQuotes, switchTo("deco")));
  await post("/admin/today", formOn(await page("/admin/today"), switchTo("standard")));
  check("going back to the current view removes the owner's stored choice and leaves Maria's", !isDeco(await page("/admin/today")) && isDeco(await (await maria.get("/admin")).text()) && (await rows()).map((row) => row.person).join() !== "owner" && (await rows()).length === 1);
  const mariaDeco = await (await maria.get("/admin")).text();
  check("the front office's DecoNetwork-style sidebar leaves out owner-only sections", !/href="\/admin\/(spend|review|staff)"/.test(mariaDeco));

  // Production staff: the frame shows only their own sections; pages stay closed.
  await jenny.post("/admin/inbox", formOn(jennyInbox, switchTo("deco")));
  const jennyDeco = await (await jenny.get("/admin/inbox")).text();
  check("production staff get the frame with only their sections and no quote search", isDeco(jennyDeco) && !jennyDeco.includes('aria-label="Search quotes"') && !/href="\/admin\/(customers|invoices)"/.test(jennyDeco));
  check("the view opens no page that was closed", (await jenny.get("/admin/customers")).headers.get("location") === "/admin/inbox" && (await jenny.get("/admin/invoices")).headers.get("location") === "/admin/inbox");
  const jennyFloor = await (await jenny.get("/admin/floor")).text();
  check("production staff's floor works in the frame, without office links", isDeco(jennyFloor) && jennyFloor.includes("Production assign") && !jennyFloor.includes('href="/admin/today"'));

  // A made-up value is read as the default; signed out, nothing is stored.
  const tampered = formOn(jennyDeco, switchTo("standard"));
  tampered.set("view", "something-else");
  await jenny.post("/admin/inbox", tampered);
  check("an unknown view is stored as the default", !isDeco(await (await jenny.get("/admin/inbox")).text()) && !(await rows()).some((row) => row.view !== "deco"));
  await database.query("DELETE FROM view_preferences");
}
