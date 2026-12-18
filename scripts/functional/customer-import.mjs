// Functional checks for importing files onto customers (/admin/customers/import). Called by run.mjs
// after the invoicing checks, against the same local test database. Adds its own customers and removes them.
const ADMIN_PASSWORD = "functional-test-password";

export async function runCustomerImportChecks({ origin, database, standIns, check }) {
  const signInPage = await (await fetch(`${origin}/admin/sign-in`)).text();
  const form = signInPage.split("<form").slice(1).map((part) => part.split("</form>")[0]).find((part) => part.includes("password"));
  const fields = new FormData();
  for (const [tag] of form.matchAll(/<input[^>]*>/g)) {
    const name = tag.match(/\sname="([^"]*)"/)?.[1];
    if (name) fields.append(name, (tag.match(/\svalue="([^"]*)"/)?.[1] ?? "").replace(/&quot;/g, '"').replace(/&amp;/g, "&"));
  }
  fields.set("password", ADMIN_PASSWORD);
  const signedIn = await fetch(`${origin}/admin/sign-in`, { method: "POST", headers: { origin }, body: fields, redirect: "manual" });
  const cookie = (signedIn.headers.getSetCookie?.() ?? []).map((value) => value.split(";")[0]).join("; ");

  const base = "/admin/customers/import";
  const plan = (candidates, headers = { cookie, origin }) =>
    fetch(`${origin}${base}/plan`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ candidates }) });
  const send = (customer, files, headers = { cookie, origin }) => {
    const body = new FormData();
    body.set("customer", JSON.stringify(customer));
    for (const [name, bytes] of files) body.append("files", new Blob([bytes]), name);
    return fetch(`${origin}${base}/files`, { method: "POST", headers, body });
  };
  const count = async (sql, params = []) => (await database.query(sql, params)).rows[0].n;
  const emails = ["import-new@example.test", "import-empty@example.test"];
  const importedCustomers = () => count("SELECT count(*)::int AS n FROM customers WHERE email = ANY($1)", [emails]);
  const cleanUp = async () => {
    await database.query("DELETE FROM attachments WHERE owner_id IN (SELECT id FROM customers WHERE email = ANY($1))", [emails]);
    await database.query("DELETE FROM customers WHERE email = ANY($1)", [emails]);
  };
  await cleanUp();

  const candidate = { key: "a", current: null, name: "Import Person", company: "Import Co", email: emails[0], phone: "909-555-0163" };
  const customer = { name: candidate.name, company: candidate.company, email: candidate.email, phone: candidate.phone };
  const hat = ["hat front.EMB", Buffer.from([1, 2, 3, 4])];
  const chest = ["chest.dst", Buffer.from([5, 6, 7])];

  check("the import page needs sign-in", (await fetch(`${origin}${base}`, { redirect: "manual" })).status !== 200);
  check("the import page opens for staff", (await (await fetch(`${origin}${base}`, { headers: { cookie } })).text()).includes("_customer-matches.csv"));
  check("the import routes need sign-in", (await plan([candidate], { origin })).status === 401 && (await send(customer, [hat], { origin })).status === 401);
  check("the import routes refuse other sites", (await plan([candidate], { cookie, origin: "https://elsewhere.test" })).status === 403 && (await send(customer, [hat], { cookie })).status === 403);

  const before = (await (await plan([candidate])).json()).matches?.[0];
  check("the preview says who would be added, and saves nothing", before?.status === "new" && (await importedCustomers()) === 0, JSON.stringify(before));
  const badEmail = (await (await plan([{ ...candidate, email: "nope" }])).json()).matches?.[0];
  check("a customer with a bad email can't be imported", badEmail?.status === "blocked" && (await send({ ...customer, email: "nope" }, [hat])).status === 400);
  const empty = await (await send({ ...customer, email: emails[1] }, [["run.exe", Buffer.from([1])]])).json();
  check("a batch with no usable file adds no customer", empty.customerId === null && empty.refused?.[0] === "run.exe" && (await importedCustomers()) === 0);

  const emailsBefore = standIns.emails.length;
  const first = await (await send(customer, [hat, chest])).json();
  check("the import adds the customer and their files", first.added === 2 && first.alreadyThere === 0 && (await importedCustomers()) === 1, JSON.stringify(first));
  const saved = (await database.query("SELECT bytes, kind FROM attachments WHERE owner_id = $1 AND file_name = 'hat front.EMB'", [first.customerId])).rows[0];
  check("the file is stored unchanged", saved?.kind === "embroidery" && Buffer.compare(saved.bytes, hat[1]) === 0);
  const again = await (await send({ ...customer, name: "Changed Name", company: "Changed Co" }, [hat, chest])).json();
  const kept = (await database.query("SELECT name, company, stripe_customer_id FROM customers WHERE id = $1", [first.customerId])).rows[0];
  check("running it again adds nothing twice", again.customerId === first.customerId && again.added === 0 && again.alreadyThere === 2);
  check("a customer already here keeps their details", kept?.name === "Import Person" && kept?.company === "Import Co");
  const changed = await (await send({ id: first.customerId }, [[hat[0], Buffer.from([9, 9, 9, 9])]])).json();
  check("a different file with the same name is kept as well", changed.added === 1);
  check("importing sends no email and adds nobody to Stripe", standIns.emails.length === emailsBefore && kept?.stripe_customer_id === null);
  const after = (await (await plan([candidate, { ...candidate, key: "b", name: "Somebody Else", company: null }])).json()).matches;
  check("the preview then finds them, with their files", after?.[0]?.status === "existing" && after[0].files.length === 3);
  check("the preview asks when the email belongs to someone else", after?.[1]?.status === "check" && after[1].customerId === first.customerId);
  check("the customer's page lists the imported files", (await (await fetch(`${origin}/admin/customers/${first.customerId}`, { headers: { cookie } })).text()).includes("hat front.EMB"));
  check("files can't be sent to a customer who is gone", (await send({ id: "00000000-0000-4000-8000-000000000000" }, [hat])).status === 404);

  await cleanUp();
}
