// Functional checks for the back office look each person chooses (standard or DecoNetwork-style). Called by
// staff.mjs with the owner's helpers, a production login (Jenny), a front-office login (Maria) and signIn.
// Only this run's made-up rows are used.

export async function runViewChecks({ origin, ownerCookie, jenny, maria, signIn, check, page, post, formOn, one, database }) {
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
  // A saved Arrange menu order that crosses groups is kept exactly; headings follow it rather than re-sorting it.
  const crossGroup = ["customers", "today", "inventory", "quotes", "invoices"];
  const crossHrefs = ["/admin/customers", "/admin/today", "/admin/inventory", "/admin", "/admin/invoices"];
  const inOrder = (list, wanted) => wanted.every((href, index) => index === 0 || (list.indexOf(wanted[index - 1]) !== -1 && list.indexOf(wanted[index - 1]) < list.indexOf(href)));
  // Arrange menu always saves every section, so the stored list is complete.
  await database.query("INSERT INTO nav_preferences (person, sections) VALUES ('owner', $1::jsonb)", [JSON.stringify([...crossGroup, "eos", "inbox", "texts", "messages", "floor", "digitizing", "blanks", "staff", "review", "spend", "pricing", "marketing"])]);
  const crossPage = await page("/admin/today");
  const ordered = sections(crossPage);
  check("the DecoNetwork-style sidebar keeps a saved order across groups", inOrder(ordered, crossHrefs) && ordered.slice(0, 5).join() === crossHrefs.join(), ordered.join(" "));
  const headings = [...crossPage.slice(crossPage.indexOf('class="deco-side')).matchAll(/class="deco-nav-heading"[^>]*>([^<]+)</g)].map((match) => match[1].replace(/&amp;/g, "&"));
  check("headings follow that order, repeating a group the order splits", headings.slice(0, 4).join("|") === "Accounts|Sales & Service|Products|Sales & Service", headings.join("|"));
  const headingIds = [...crossPage.matchAll(/<h2 id="(deco-nav-[^"]+)"/g)].map((match) => match[1]);
  check("sidebar heading ids are unique on the page", headingIds.length > 0 && new Set(headingIds).size === headingIds.length, headingIds.join(" "));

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
  // Group by, Text reminders and Order & due dates: the standard page's own remembered choices, with the same effect.
  const listed = await page("/admin/invoices");
  const monthName = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "America/Los_Angeles" }).format(new Date());
  check(
    "Invoices: Group by and both switches are there, grouped by month and without dates by default",
    ["Group by", ">Daily<", ">Weekly<", ">Monthly<", "Text reminders", "Order &amp; due dates"].every((text) => listed.includes(text)) && listed.includes('class="deco-group-row"') && listed.replace(/<!-- -->/g, "").includes(`<span>${monthName}</span>`) && !listed.includes(">Order date<"),
  );
  const choice = async (setting, value) => {
    const fields = formOn(listed, `name="setting" value="${setting}"`);
    fields.set("value", value);
    const response = await post("/admin/invoices", fields);
    return response.headers.get("set-cookie")?.split(";")[0] ?? "";
  };
  const datesOn = await choice("details", "on");
  const daily = await choice("group", "daily");
  const remindersOff = await choice("reminders", "off");
  const chosen = (await (await fetch(`${origin}/admin/invoices`, { headers: { cookie: `${ownerCookie}; ${datesOn}; ${daily}; ${remindersOff}` } })).text()).replace(/<!-- -->/g, "");
  check(
    "Invoices: the switches set the same remembered choices as the standard page",
    datesOn.startsWith("invoice_list_details=on") && daily.startsWith("invoice_list_group=daily") && remindersOff.startsWith("invoice_list_reminders=off"),
    `${datesOn} ${daily} ${remindersOff}`,
  );
  check("Invoices: Order & due dates adds the order and due date columns", chosen.includes(">Order date<") && chosen.includes(">Needed by<") && chosen.includes("Ordered ") && chosen.includes('aria-checked="true"'));
  check("Invoices: Group by Daily groups the rows by day", /<span>(Sun|Mon|Tue|Wed|Thu|Fri|Sat), [^<]+<\/span>/.test(chosen));
  check("Invoices: Text reminders off hides the reminder links, and Reset is offered", !chosen.includes(">Text reminder<") && chosen.includes('name="setting" value="reset"'));
  const standardWithChoices = async () => {
    await database.query("DELETE FROM view_preferences WHERE person = 'owner'");
    const html = (await (await fetch(`${origin}/admin/invoices`, { headers: { cookie: `${ownerCookie}; ${datesOn}; ${daily}; ${remindersOff}` } })).text()).replace(/<!-- -->/g, "");
    await database.query("INSERT INTO view_preferences (person, view) VALUES ('owner', 'deco')");
    return html;
  };
  const standardChosen = await standardWithChoices();
  check("the same choices show on the standard Invoices page", !standardChosen.includes('class="deco-view') && standardChosen.includes("Ordered ") && /aria-label="(Sun|Mon|Tue|Wed|Thu|Fri|Sat), /.test(standardChosen) && !standardChosen.includes(">Text reminder<"));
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
  // Each sidebar link's address, whatever order the tag's attributes come in.
  const standardLinks = (html) => [...new Set([...html.matchAll(/<a\b[^>]*>/g)].map(([tag]) => tag).filter((tag) => tag.includes('class="flex min-h-10')).map((tag) => tag.match(/\shref="(\/admin[^"]*)"/)?.[1]).filter(Boolean))];
  const standardOrdered = standardLinks(await page("/admin/today"));
  check("the standard sidebar shows the same saved order", standardOrdered.slice(0, 5).join() === crossHrefs.join(), standardOrdered.join(" "));
  await database.query("DELETE FROM nav_preferences");
  const mariaDeco = await (await maria.get("/admin")).text();
  check("the front office's DecoNetwork-style sidebar leaves out owner-only sections", !/href="\/admin\/(spend|review|staff)"/.test(mariaDeco));
  // A saved order naming a section the person can't open keeps the rest in order and still leaves it out.
  const mariaId = (await one("SELECT id::text FROM staff WHERE username = 'maria'")).id;
  await database.query("INSERT INTO nav_preferences (person, sections) VALUES ($1, $2::jsonb)", [mariaId, JSON.stringify(["customers", "staff", "today", "spend", "invoices", "quotes", "inbox", "texts", "messages", "blanks", "inventory", "pricing", "eos", "floor", "digitizing", "review", "marketing"])]);
  const mariaOrdered = sections(await (await maria.get("/admin")).text());
  check("a cross-group order keeps permission limits", !mariaOrdered.some((href) => /\/admin\/(spend|review|staff)$/.test(href)) && inOrder(mariaOrdered, ["/admin/customers", "/admin/today", "/admin/invoices"]), mariaOrdered.join(" "));
  await database.query("DELETE FROM nav_preferences");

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
