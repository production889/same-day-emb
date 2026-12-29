// Functional checks for team messages. Called by staff.mjs with the owner signed in, plus Jenny (production)
// and Maria (front office).
export async function runTeamMessageChecks({ jenny, maria, check, page, post, formOn, one, database }) {
  await database.query("DELETE FROM team_messages; DELETE FROM team_members; DELETE FROM team_threads WHERE kind <> 'shop'");
  const text = (response) => response.text().then((html) => html.replace(/<!-- -->/g, ""));
  const owner = { get: async (path) => new Response(await page(path)), post };
  const read = async (person, path) => text(await person.get(path));
  const alerts = async (person) => (await person.get("/admin/inbox/alerts")).json();
  const count = async (sql, params = []) => (await one(sql, params)).n;
  const { id: jennyId } = await one("SELECT id::text FROM staff WHERE username = 'jenny'");
  const { id: mariaId } = await one("SELECT id::text FROM staff WHERE username = 'maria'");

  const shops = await database.query("SELECT id::text FROM team_threads WHERE kind = 'shop'");
  check("there is exactly one Whole shop conversation", shops.rows.length === 1);
  const shop = shops.rows[0].id;
  const at = (thread) => `/admin/messages?thread=${thread}`;

  /** Sends in an open conversation, the way the page's form does. */
  const send = async (person, thread, body) => {
    const form = formOn(await read(person, at(thread)), 'name="thread"');
    if (form === null) return { location: null };
    form.set("body", body);
    const response = await person.post(at(thread), form);
    return { location: response.headers.get("location") };
  };
  /** Starts a one-on-one or group from the New message form. */
  const start = async (person, keys, body, name = "") => {
    const form = formOn(await read(person, "/admin/messages?new"), "first-message");
    if (form === null) return { location: null };
    for (const key of keys) form.append("person", key);
    form.set("body", body);
    form.set("name", name);
    const response = await person.post("/admin/messages?new", form);
    return { location: response.headers.get("location"), html: await text(response) };
  };

  // The whole shop.
  check("everyone in the shop sees Messages in the menu", (await Promise.all([owner, maria, jenny].map((person) => read(person, "/admin/messages")))).every((html) => html.includes('href="/admin/messages"') && html.includes("Whole shop")));
  const before = await alerts(jenny);
  const sent = await send(maria, shop, "Hoodies for the 3pm pickup are on the rack");
  check("a message to the whole shop is saved, with who wrote it", sent.location === at(shop) && (await count("SELECT count(*)::int AS n FROM team_messages WHERE thread_id = $1 AND author = $2 AND author_name = 'Maria'", [shop, mariaId])) === 1, String(sent.location));
  const jennyAlerts = await alerts(jenny);
  check(
    "someone else's message shows in the corner card, with a newer time so the sound plays",
    jennyAlerts.messages.unread === 1 && jennyAlerts.messages.newest?.from === "Maria" && jennyAlerts.messages.newest?.title === "Whole shop" && jennyAlerts.latest > before.latest,
    JSON.stringify(jennyAlerts.messages),
  );
  check("and in the menu count", (await read(jenny, "/admin/inbox")).includes("with new messages"));
  check("the writer isn't alerted to their own message", (await alerts(maria)).messages.unread === 0);
  await jenny.get(at(shop));
  check("opening the conversation marks it read", (await alerts(jenny)).messages.unread === 0);

  // Production staff see prices hidden.
  await send(maria, shop, "That job was $350.00 in the end");
  const jennyView = await read(jenny, at(shop));
  check("production staff see dollar amounts hidden; the office sees them", !jennyView.includes("$350.00") && jennyView.includes("[price hidden]") && (await read(maria, at(shop))).includes("$350.00"));
  await send(maria, shop, "Another $99 one");
  check("including in the corner card", !(await alerts(jenny)).messages.newest?.body.includes("$99"));

  // Empty messages.
  const empty = await send(jenny, shop, "   ");
  check("an empty message isn't sent", empty.location?.includes("notice=empty") && (await count("SELECT count(*)::int AS n FROM team_messages WHERE author = $1", [jennyId])) === 0, String(empty.location));

  // One-on-ones.
  const first = await start(owner, [mariaId], "Can you call the hat supplier?");
  const direct = first.location?.match(/thread=(\d+)/)?.[1] ?? null;
  const again = await start(maria, ["owner"], "Called them, they ship Monday");
  check("a one-on-one is made once per pair, whoever starts it", direct !== null && again.location === at(direct) && (await count("SELECT count(*)::int AS n FROM team_threads WHERE kind = 'direct'")) === 1, `${first.location} ${again.location}`);
  check("its title is the other person", (await read(maria, at(direct))).includes(">Owner</h2>") && (await read(owner, at(direct))).includes(">Maria</h2>"));

  // Groups, and keeping people out of ones they aren't in.
  const padded = (await start(owner, [mariaId, "not-a-person"], "Prices for the school order")).location;
  check("someone who isn't on the team is left out of a pick", padded === at(direct) && (await count("SELECT count(*)::int AS n FROM team_members WHERE person = 'not-a-person'")) === 0, String(padded));
  const made = await start(owner, [mariaId, jennyId], "Saturday crew, we open at 8", "Saturday rush");
  const saturday = made.location?.match(/thread=(\d+)/)?.[1] ?? null;
  check("picking more than one person makes a named group", saturday !== null && (await one("SELECT kind, name FROM team_threads WHERE id = $1", [saturday]))?.name === "Saturday rush" && (await read(jenny, at(saturday))).includes("Saturday rush"));
  check("a one-on-one isn't listed for anyone else", !(await read(jenny, "/admin/messages")).includes(`thread=${direct}"`));
  check("and can't be opened by address", !(await read(jenny, at(direct))).includes("hat supplier"));
  const directBefore = await count("SELECT count(*)::int AS n FROM team_messages WHERE thread_id = $1", [direct]);
  const sneaky = formOn(await read(jenny, at(shop)), 'name="thread"');
  sneaky.set("thread", direct);
  sneaky.set("body", "Jenny was here");
  await jenny.post(at(shop), sneaky);
  check("or written in by posting its id", (await count("SELECT count(*)::int AS n FROM team_messages WHERE thread_id = $1", [direct])) === directBefore);
  const nobody = await start(jenny, ["not-a-person"], "Hello?");
  check("a thread can't be started with nobody real in it", !nobody.location?.includes("thread=") && (await count("SELECT count(*)::int AS n FROM team_threads WHERE kind <> 'shop'")) === 2, String(nobody.location));
}

/**
 * Who may use team messages: the owner, an Integrator, the front office and production. A signed-out visitor, a
 * digitizer and a marketing login are kept out of the page, the alerts and the send action, and can't be picked.
 * Called by staff.mjs after the other role checks; the logins made here are turned off at the end.
 */
export async function runTeamMessageRoleChecks({ as, visitor, jenny, choose, submit, check, page, formOn, one, database }) {
  const text = (response) => response.text().then((html) => html.replace(/<!-- -->/g, ""));
  const { id: shop } = await one("SELECT id::text FROM team_threads WHERE kind = 'shop'");
  const at = `/admin/messages?thread=${shop}`;
  const login = async (name, username, role, password) => {
    const made = await submit("/admin/staff", "Add person", { name, username, role, email: `${username}@example.test` });
    const link = (await made.response.text()).match(/\/admin\/welcome\/([\w-]{20,100})/)?.[0] ?? null;
    const { id } = await one("SELECT id::text FROM staff WHERE username = $1", [username]);
    return { person: as((await choose(link, password)).cookie), id };
  };
  const ivy = await login("Ivy Integrator", "ivy.integrator", "integrator", "runs the shop daily");
  const dee = await login("Dee Digitizer", "dee.digitizer", "digitizer", "stitches and pathways");
  const max = await login("Max Marketing", "max.marketing", "marketing", "posts and reels daily");

  const signedOut = await visitor.get("/admin/messages");
  check("a signed-out visitor is sent to sign in from Messages", signedOut.headers.get("location") === "/admin/sign-in");

  const ivyPage = await text(await ivy.person.get(at));
  check("an Integrator sees Messages in the menu and the Whole shop conversation", ivyPage.includes('href="/admin/messages"') && ivyPage.includes("Whole shop") && ivyPage.includes('name="thread"'));
  const ivyForm = formOn(ivyPage, 'name="thread"');
  ivyForm?.set("body", "Integrator check-in for the role checks");
  await ivy.person.post(at, ivyForm);
  const jennyAlerts = await (await jenny.get("/admin/inbox/alerts")).json();
  check("an Integrator can write to the whole shop, and production is alerted", (await one("SELECT count(*)::int AS n FROM team_messages WHERE author = $1 AND body = 'Integrator check-in for the role checks'", [ivy.id])).n === 1 && jennyAlerts.messages.newest?.from === "Ivy Integrator");
  const picks = await page("/admin/messages?new");
  check("an Integrator can be picked for a message; a digitizer and marketing can't", picks.includes(`value="${ivy.id}"`) && !picks.includes(`value="${dee.id}"`) && !picks.includes(`value="${max.id}"`));

  for (const [label, who] of [["a digitizer", dee], ["a marketing login", max]]) {
    const pages = await Promise.all([who.person.get("/admin/messages"), who.person.get(at), who.person.get("/admin/messages?new")]);
    check(`${label} is sent away from Messages`, pages.every((response) => response.status >= 300 && response.status < 400 && !(response.headers.get("location") ?? "").startsWith("/admin/messages")), JSON.stringify(pages.map((response) => [response.status, response.headers.get("location")])));
    const alerts = await (await who.person.get("/admin/inbox/alerts")).json();
    check(`${label} gets no message alerts`, alerts.messages.unread === 0 && alerts.messages.newest === null);
    const ownerForm = formOn(await page(at), 'name="thread"');
    ownerForm.set("body", `Sneaky note from ${label}`);
    await who.person.post(at, ownerForm);
    check(`${label} can't send by posting the form`, (await one("SELECT count(*)::int AS n FROM team_messages WHERE body = $1", [`Sneaky note from ${label}`])).n === 0);
  }

  await database.query("UPDATE staff SET active = false WHERE username IN ('ivy.integrator', 'dee.digitizer', 'max.marketing')");
}
