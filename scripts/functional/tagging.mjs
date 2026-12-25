// Functional checks for internal notes and tagging. Called by staff.mjs with the owner signed in, plus
// Jenny (production) and Maria (front office).
export async function runTaggingChecks({ visitor, jenny, maria, check, page, post, formOn, one, database, standIns }) {
  const phone = "+16265550177";
  const other = "+16265550178";
  const at = (path, number = phone) => `${path}?phone=${encodeURIComponent(number)}`;
  const text = (response) => response.text().then((html) => html.replace(/<!-- -->/g, ""));
  const read = async (person, path) => text(await person.get(path));
  const alerts = async (person) => (await person.get("/admin/inbox/alerts")).json();
  const save = async (number, direction, kind, body, sid) =>
    database.query("INSERT INTO sms_messages (direction, phone, body, kind, twilio_sid, status, media_count) VALUES ($1, $2, $3, $4, $5, 'received', $6)", [direction, number, body, kind, sid, sid.includes("pic") ? 1 : 0]);
  await save(phone, "in", "inbound", "Can you use the image I sent?", "SMtagpic1");
  await save(phone, "out", "quote-link", "Your quote is ready: https://shop.test/q/secretquotetoken", "SMtag2");
  await save(phone, "out", "reply", "Those hats are $350.00 for all of them", "SMtag3");
  await save(phone, "in", "inbound", "I can't pay here https://shop.test/q/secretquotetoken/pay", "SMtag4");
  await save(other, "in", "inbound", "A different customer's secret", "SMothpic1");
  const picture = async (sid) => {
    const { randomUUID } = await import("node:crypto");
    const id = randomUUID();
    await database.query("INSERT INTO sms_media (id, message_sid, media_sid, content_type, bytes) VALUES ($1, $2, $3, 'image/png', $4)", [id, sid, `ME${sid}`, Buffer.from("89504e470d0a1a0a", "hex")]);
    await database.query("UPDATE sms_messages SET media_saved_at = now() WHERE twilio_sid = $1", [sid]);
    return `/admin/texts/pictures/${id}`;
  };
  const tagPicture = await picture("SMtagpic1");
  const otherPicture = await picture("SMothpic1");
  const texts = () => standIns.texts.length;
  const note = async (person, path, body) => {
    const form = formOn(await read(person, path), "Save note");
    form.set("note", body);
    return person.post(path, form);
  };
  const owner = { get: async (path) => new Response(await page(path)), post };

  // The newest picture beside each conversation.
  const preview = async (number) => (await read(maria, "/admin/texts")).split("<li").find((row) => row.includes(`/admin/texts?phone=${encodeURIComponent(number)}"`))?.match(/<img[^>]* src="([^"]+)"/)?.[1] ?? null;
  const blank = "+16265550180";
  await save(blank, "in", "inbound", "No pictures here", "SMprev1");
  check("the list shows each conversation's own picture, and none where there isn't one", (await preview(phone)) === tagPicture && (await preview(other)) === otherPicture && (await preview(blank)) === null);
  await database.query("INSERT INTO sms_messages (direction, phone, body, kind, status, media_count, sent_media) VALUES ('out', $1, 'Two proofs', 'reply', 'sent', 2, $2)", [blank, ["/api/uploads/a/first.jpg", "/api/uploads/a/last.jpg"]]);
  check("a picture the shop sent is shown too", (await preview(blank)) === "/api/uploads/a/last.jpg");
  await save(blank, "in", "inbound", "", "SMprevpic2");
  const newestPicture = await picture("SMprevpic2");
  await save(blank, "in", "inbound", "Like this one", "SMprev3");
  check("a newer picture replaces the older one, and stays after a text without one", (await preview(blank)) === newestPicture);
  await database.query("DELETE FROM sms_media WHERE message_sid = 'SMprevpic2'");
  await database.query("DELETE FROM sms_messages WHERE phone = $1", [blank]);

  // The list is grouped by day.
  const oldNumber = "+16265550181";
  await save(oldNumber, "in", "inbound", "From a while back", "SMold1");
  await database.query("UPDATE sms_messages SET created_at = '2025-03-04T20:00:00Z' WHERE phone = $1", [oldNumber]);
  // What comes before the first heading is the menu, which has its own "Today".
  const dayOf = (html, label) => html.split("<h3").slice(1).find((part) => part.includes(`>${label}</span>`)) ?? "";
  const grouped = await read(maria, "/admin/texts");
  const oldDay = dayOf(grouped, "Tue, Mar 4, 2025");
  check("texts are grouped by day: today open, older days minimized with their count of new texts", dayOf(grouped, "Today").includes('aria-expanded="true"') && oldDay.includes('aria-expanded="false"') && oldDay.includes("From a while back") && oldDay.includes("1 new"), oldDay.slice(0, 300));
  check("a chat in an older day opens that day", dayOf(await read(maria, at("/admin/texts", oldNumber)), "Tue, Mar 4, 2025").includes('aria-expanded="true"'));
  check("search results aren't minimized", !(await read(maria, "/admin/texts?q=while+back")).includes("aria-expanded=\"false\" aria-controls"));
  await database.query("DELETE FROM sms_messages WHERE phone = $1", [oldNumber]);

  // The number beside Texts in the menu.
  const waiting = async (path = "/admin") => Number((await read(maria, path)).match(/>(\d+)<span class="sr-only"> waiting for a reply/)?.[1] ?? 0);
  const third = "+16265550179";
  const start = await waiting();
  await save(third, "in", "inbound", "Are you open?", "SMwait1");
  await save(third, "in", "inbound", "Hello?", "SMwait2");
  check("a customer waiting for a reply is counted once in the menu, on every page", (await waiting()) === start + 1 && (await waiting("/admin/invoices")) === start + 1, String(start));
  check("reading the text doesn't lower the count", (await waiting(at("/admin/texts", third))) === start + 1 && (await waiting()) === start + 1);
  await database.query("INSERT INTO sms_messages (direction, phone, body, kind, status) VALUES ('out', $1, 'We are', 'reply', 'failed')", [third]);
  check("a reply that failed to send doesn't lower it either", (await waiting()) === start + 1);
  await database.query("INSERT INTO sms_opt_outs (phone) VALUES ($1)", [third]);
  check("a number that replied STOP isn't counted", (await waiting()) === start);
  await database.query("DELETE FROM sms_opt_outs WHERE phone = $1", [third]);
  const { randomUUID: quoteUuid } = await import("node:crypto");
  const aiQuote = quoteUuid();
  await database.query("INSERT INTO quotes (id, status, customer_phone, transcript) VALUES ($1, 'in-progress', $2, '[]')", [aiQuote, third]);
  await database.query("INSERT INTO sms_agent_sessions (phone, quote_id, first_message_id) VALUES ($1, $2, 1)", [third, aiQuote]);
  const withAi = await waiting();
  await database.query("UPDATE sms_messages SET created_at = created_at - interval '11 minutes' WHERE phone = $1", [third]);
  check("a text the AI is handling is only counted once it goes ten minutes unanswered", withAi === start && (await waiting()) === start + 1, String(withAi));
  await save(third, "out", "reply", "Yes, until 6", "SMwait3");
  check("answering lowers the count", (await waiting()) === start);
  await database.query("DELETE FROM sms_agent_sessions WHERE phone = $1", [third]);
  await database.query("DELETE FROM quotes WHERE id = $1", [aiQuote]);
  await database.query("DELETE FROM sms_messages WHERE phone = $1", [third]);

  // Searching the conversations.
  const { randomUUID: newId } = await import("node:crypto");
  const linkedTo = newId();
  await database.query("INSERT INTO customers (id, name, company, email) VALUES ($1, 'Zelda Quill', 'Quill Bakery', $2)", [linkedTo, `${linkedTo}@quill.test`]);
  await database.query("INSERT INTO customer_phones (phone, customer_id) VALUES ($1, $2) ON CONFLICT (phone) DO UPDATE SET customer_id = EXCLUDED.customer_id", [other, linkedTo]);
  const found = async (q) => {
    const html = await read(maria, `/admin/texts?q=${encodeURIComponent(q)}`);
    return { html, phones: [phone, other].map((number) => html.includes(`/admin/texts?phone=${encodeURIComponent(number)}&amp;q=`)).join() };
  };
  const byName = await found("quill ZELDA");
  check("texts can be searched by customer name", byName.phones === "false,true" && byName.html.includes("1 conversation found"), byName.phones);
  await database.query("DELETE FROM customer_phones WHERE phone = $1", [other]);
  await database.query("UPDATE customers SET phone = '(626) 555-0178' WHERE id = $1", [linkedTo]);
  const unlinkedName = await found("quill");
  check("a customer found by the phone on their record is shown by name", unlinkedName.phones === "false,true" && unlinkedName.html.includes("Zelda Quill"), unlinkedName.phones);
  check("texts can be searched by email and by part of a number", (await found(`${linkedTo}@quill`)).phones === "false,true" && (await found("(626) 555-0177")).phones === "true,false");
  const byWords = await found("image sent");
  check("texts can be searched by words in an older message, which is the one shown", byWords.phones === "true,false" && byWords.html.includes("Can you use the image I sent?") && !byWords.html.includes("pay here"), byWords.phones);
  check("a search treats curly quotes and % as plain text", (await found("can’t pay")).phones === "true,false" && (await found("100%_zz")).html.includes("Nothing matches"));
  await database.query("DELETE FROM customers WHERE id = $1", [linkedTo]);

  check("before being tagged, production staff can't open the conversation or its picture", (await jenny.get(at("/admin/inbox"))).headers.get("location") === "/admin/inbox" && (await jenny.get(tagPicture)).status === 404);
  check("alerts need sign-in, and start empty", (await visitor.get("/admin/inbox/alerts")).status === 401 && (await alerts(jenny)).unread === 0 && (await alerts(jenny)).latest === 0);

  const before = texts();
  const tagged = await note(maria, at("/admin/texts"), "@Jenny can we print this? They paid $350");
  const officeView = await read(maria, at("/admin/texts"));
  check("a note with an @ is saved and tags the person", tagged.headers.get("location")?.includes("note=tagged") && officeView.includes("@Jenny can we print this?") && officeView.includes("not seen yet") && officeView.includes("waiting on Jenny"), String(tagged.headers.get("location")));
  check("a note is never texted to the customer", texts() === before && (await one("SELECT count(*)::int AS n FROM sms_messages WHERE body LIKE '%can we print this%'")).n === 0);
  const ping = await alerts(jenny);
  // Only what the alert shows: the person's random id and the time beside it can contain any digits.
  check("the tagged person is alerted, without the price", ping.unread === 1 && ping.latest > 0 && ping.newest.from === "Maria" && ping.newest.note.includes("[price hidden]") && !JSON.stringify(ping.newest).includes("350"), JSON.stringify(ping));
  check("nobody else is alerted", (await alerts(maria)).unread === 0);
  check("the tag shows on their page", (await read(jenny, "/admin/inbox")).includes("can we print this?"));

  const jennyView = await read(jenny, at("/admin/inbox"));
  // Random ids can contain any digits: form actions and their keys, row ids, and the page's nonce.
  const withoutIds = (html) => html.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9a-f]{32,}|nonce(=|\\*":)\\*"[\w+/=]+/g, "");
  const price = withoutIds(jennyView).match(/.{0,60}350.{0,60}/)?.[0] ?? "";
  check("production staff see the customer's message, the note and the picture", jennyView.includes("Can you use the image I sent?") && jennyView.includes("Internal note") && jennyView.includes(tagPicture) && (await jenny.get(tagPicture)).status === 200);
  check("nothing about money reaches their browser", !jennyView.includes("secretquotetoken") && price === "" && jennyView.includes("handled by the front office") && !/\/admin\/(invoices|quotes|customers)/.test(jennyView), price);
  check("the office still sees it all", officeView.includes("secretquotetoken") && officeView.includes("$350.00"));
  check("a tag opens only that conversation", (await jenny.get(at("/admin/inbox", other))).headers.get("location") === "/admin/inbox" && (await jenny.get(otherPicture)).status === 404 && (await jenny.get(at("/admin/texts"))).headers.get("location") === "/admin/inbox");
  check("opening it counts as seen", (await alerts(jenny)).unread === 0 && /· seen /.test(await read(maria, at("/admin/texts"))));

  // Posting her own forms with another customer's number.
  const reply = formOn(await read(jenny, at("/admin/inbox")), "Reply to the customer");
  reply.set("body", "Should not go out");
  reply.set("phone", other);
  const strayNote = formOn(await read(jenny, at("/admin/inbox")), "Save note");
  strayNote.set("note", "@jenny let me in");
  strayNote.set("phone", other);
  await jenny.post(at("/admin/inbox"), reply);
  await jenny.post(at("/admin/inbox"), strayNote);
  check("they can't text or let themselves into another conversation", texts() === before && (await one("SELECT count(*)::int AS n FROM text_notes WHERE phone = $1", [other])).n === 0 && (await one("SELECT count(*)::int AS n FROM text_tags WHERE phone = $1", [other])).n === 0);
  const pause = formOn((await page(at("/admin/texts"))), "Let the AI take a new quote");
  await jenny.post(at("/admin/inbox"), pause);
  check("they can't turn the AI on", (await one("SELECT count(*)::int AS n FROM sms_agent_sessions WHERE phone = $1", [phone])).n === 0);

  reply.set("phone", phone);
  reply.set("body", "Hi, Jenny here. Yes, that image works.");
  const sent = await jenny.post(at("/admin/inbox"), reply);
  const answer = await one("SELECT sent_by, kind FROM sms_messages WHERE body = 'Hi, Jenny here. Yes, that image works.'");
  check("they can reply to the customer, and the office sees who answered", sent.headers.get("location")?.includes("text=sent") && sent.headers.get("location")?.startsWith("/admin/inbox") && standIns.texts.at(-1).to === phone && answer?.sent_by === "Jenny" && (await read(maria, at("/admin/texts"))).includes("Reply · Jenny"), String(sent.headers.get("location")));

  const seenAt = (await alerts(jenny)).latest;
  await save(phone, "in", "inbound", "Great, thank you", "SMtag5");
  const again = await alerts(jenny);
  check("a new text from that customer alerts them again", again.unread === 1 && again.latest > seenAt);
  await save(other, "in", "inbound", "Hello?", "SMtag6");
  check("a text from another customer doesn't", (await alerts(jenny)).latest === again.latest);

  // Asking back, and finishing.
  const askBack = await note(jenny, at("/admin/inbox"), "@maria and @owner they want more. @jeny");
  check("production staff can tag the office back, and a name nobody has is pointed out", askBack.headers.get("location")?.includes("note=unknown") && (await alerts(maria)).newest?.from === "Jenny" && (await page("/admin/inbox")).includes("they want more"));
  await jenny.post(at("/admin/inbox"), formOn(await read(jenny, at("/admin/inbox")), ">Done<"));
  check("Done takes it off their list and closes the conversation to them", (await jenny.get(at("/admin/inbox"))).headers.get("location") === "/admin/inbox" && (await jenny.get(tagPicture)).status === 404 && /done [A-Z]/.test(await read(maria, at("/admin/texts"))));
  const reopened = await jenny.post("/admin/inbox", formOn(await read(jenny, "/admin/inbox"), "Open again"));
  check("their own Done can be undone", reopened.headers.get("location") === at("/admin/inbox") && (await jenny.get(at("/admin/inbox"))).status === 200);

  const someoneElses = formOn(await read(jenny, at("/admin/inbox")), ">Done<");
  someoneElses.set("person", "owner");
  await jenny.post(at("/admin/inbox"), someoneElses);
  check("production staff can only finish their own tag", (await one("SELECT done_at FROM text_tags WHERE phone = $1 AND person = 'owner'", [phone])).done_at === null);
  const back = formOn(await read(jenny, "/admin/inbox"), "Open again");
  await note(owner, at("/admin/texts"), "@jenny one more thing");
  const { person } = await one("SELECT person FROM text_tags WHERE phone = $1 AND done_at IS NULL AND person NOT IN ('owner', (SELECT id::text FROM staff WHERE username = 'maria'))", [phone]);
  const take = (await page(at("/admin/texts"))).split("<form").slice(1).map((part) => `<form${part.split("</form>")[0]}</form>`).find((part) => part.includes(`value="${person}"`));
  await post(at("/admin/texts"), formOn(take, "Done"));
  await jenny.post("/admin/inbox", back);
  check("when the office ends a tag, they can't open it again themselves", (await jenny.get(at("/admin/inbox"))).headers.get("location") === "/admin/inbox");
  const plain = await note(maria, at("/admin/texts"), "Called them, all good");
  check("a note without an @ is just kept", plain.headers.get("location")?.includes("note=saved"));
}
