// Functional checks for the marketing videos: what a marketing login can and can't reach, adding, moving,
// posting, deleting, and bringing in the planner sheet. Called by staff.mjs. Made-up videos only.

export async function runMarketingChecks({ origin, ownerCookie, submit, as, visitor, jenny, maria, addPerson, choose, check, page, formOn, one, database, standIns }) {
  await database.query("DELETE FROM marketing_videos");
  const text = async (response) => (await response.text()).replace(/<!-- -->/g, "");
  const video = (title) => one("SELECT *, id::text, to_char(month, 'YYYY-MM') AS month, posted_on::text, due::text AS due_on FROM marketing_videos WHERE title = $1", [title]);

  // --- Who gets in ----------------------------------------------------------------------------------
  const inAs = await choose(await addPerson("Mia Marketing", "mia", "marketing"), "lights camera thread");
  const mia = as(inAs.cookie);
  const board = await text(await mia.get("/admin/marketing"));
  check("a marketing login lands on the marketing page, with nothing else in the menu", inAs.location === "/admin/marketing" && board.includes("Not started") && !/href="\/admin\/(today|inbox|floor|customers|invoices|texts|digitizing)"/.test(board), String(inAs.location));
  const quote = await one("SELECT id::text FROM quotes LIMIT 1");
  const paths = ["/admin", "/admin/today", "/admin/floor", "/admin/inbox", "/admin/digitizing", "/admin/invoices", "/admin/customers", "/admin/texts", "/admin/blanks", "/admin/pricing", "/admin/spend", "/admin/staff", "/admin/review", `/admin/quotes/${quote.id}`];
  const opened = [];
  for (const path of paths) {
    const response = await mia.get(path);
    const body = await response.text();
    if ((response.headers.get("location") !== "/admin/marketing" && !body.includes("/admin/marketing")) || body.includes("Back office sections")) opened.push(`${path} ${response.status}`);
  }
  check("a marketing login is sent away from every other page", opened.length === 0, opened.join(", "));
  const routes = await Promise.all([mia.get(`/admin/files/${quote.id}/logo.png`), mia.get("/admin/blanks/lookup?style=K500"), mia.get(`/admin/floor/dst/${quote.id}`), mia.post("/admin/attachments", new FormData()), mia.post("/admin/customers/import/plan", "{}")]);
  check("a marketing login can't fetch files or look-ups by address", routes.every((response) => response.status === 401 || response.status === 404), JSON.stringify(routes.map((response) => response.status)));
  const alerts = await (await mia.get("/admin/inbox/alerts")).json();
  check("a marketing login gets no conversation alerts, and can't be tagged", alerts.newest === null && alerts.unread === 0 && !(await page("/admin/texts?phone=%2B16265550155")).includes("Mia Marketing"));
  const away = await jenny.get("/admin/marketing");
  check("production staff and visitors can't open marketing", !(await text(away)).includes("Not started") && !(await text(await visitor.get("/admin/marketing"))).includes("Not started"));
  check("the front office can open marketing", (await text(await maria.get("/admin/marketing"))).includes("Not started"));

  // --- Instagram's numbers -----------------------------------------------------------------------------
  const shows = {};
  for (const state of ["expired", "no-permission", "no-account", "down"]) {
    standIns.settings.instagram = state;
    shows[state] = await text(await mia.get("/admin/marketing"));
  }
  check("an expired token, a missing permission, no account and Instagram being down each say so, and the board still works", shows.expired.includes("has expired") && shows["no-permission"].includes("without permission") && shows["no-account"].includes("which account to show") && shows.down.includes("couldn&#x27;t be loaded") && Object.values(shows).every((html) => html.includes("By month") && html.includes("New video")));
  check("Instagram's own error text isn't shown", Object.values(shows).every((html) => !html.includes("stand-in detail")));
  const before = standIns.instagramRequests.length;
  await jenny.get("/admin/marketing");
  await visitor.get("/admin/marketing");
  check("production staff and visitors cause no request to Instagram", standIns.instagramRequests.length === before);
  standIns.settings.instagram = "ok";
  const numbers = await text(await mia.get("/admin/marketing"));
  check("Instagram's numbers show, a zero as 0 and a missing one as no figure", ["@shop.stand.in", "1,234", "4,321", "98,765", "210", ">0</dd>", "No figure"].every((part) => numbers.includes(part)));
  check("the page says 28 days were requested, not that the numbers cover them", numbers.includes("28 days requested") && numbers.includes("they may cover less") && !numbers.includes("· last 28 days"));
  const asked = standIns.instagramRequests;
  check("Instagram is asked which account the token is for, then for that account's numbers", asked.at(-2).url.startsWith("/instagram/v27.0/me/assigned_instagram_accounts?") && asked.at(-1).url.startsWith("/instagram/v27.0/17841400000000001/insights?"));
  check("the token goes only in the header of read requests, and never to the browser", asked.every((request) => request.method === "GET" && request.authorization === "Bearer functional-test-instagram-token-not-real" && !request.url.includes("token")) && ![...Object.values(shows), numbers].some((html) => html.includes("functional-test-instagram-token")));
  const loaded = asked.length;
  standIns.settings.instagram = "down";
  check("the numbers are kept for a while instead of asked for on every page", (await text(await maria.get("/admin/marketing"))).includes("98,765") && asked.length === loaded);

  // --- TikTok's numbers --------------------------------------------------------------------------------
  const tiktok = {};
  const runOut = () => database.query("UPDATE tiktok_connection SET access_until = now()");
  await database.query("DELETE FROM tiktok_connection");
  const connection = "/admin/marketing/tiktok";
  const ownerLink = `href="${connection}"`;
  const notConnected = [await text(await mia.get("/admin/marketing")), await page("/admin/marketing")];
  check("before it is connected TikTok says so, and only the owner gets the Connect link", notConnected.every((html) => html.includes("TikTok isn&#x27;t connected yet")) && !notConnected[0].includes(ownerLink) && notConnected[1].includes(ownerLink));
  const others = [mia, maria, jenny, visitor];
  const ownerPage = await page(connection);
  const connectForm = formOn(ownerPage, "Connect TikTok");
  const turnedAway = [];
  for (const person of others) {
    const seen = await text(await person.get(connection));
    const sent = await person.post(connection, connectForm);
    const back = await person.get(`${connection}/return?code=x&state=x`);
    turnedAway.push(!seen.includes("return address") && !(sent.headers.get("location") ?? "").includes("authorize") && !(back.headers.get("location") ?? "").includes("notice="));
  }
  check("only the owner can open the connection page, start a sign-in or finish one", turnedAway.every(Boolean) && connectForm !== null && standIns.tiktokRequests.length === 0, JSON.stringify(turnedAway));
  check("the page shows the return address to register", ownerPage.includes(`${origin}${connection}/return`));

  // The owner's browser: to TikTok, and back with what TikTok sends.
  const start = async (label) => {
    const { response } = await submit(connection, label);
    const state = response.headers.getSetCookie().find((value) => value.startsWith("sde_tiktok_state_"));
    const back = await fetch(response.headers.get("location"), { redirect: "manual" });
    return { to: new URL(response.headers.get("location")), state, back: new URL(back.headers.get("location")) };
  };
  const comeBack = (url, states) => as([ownerCookie, ...[states].flat().filter(Boolean).map((state) => state.split(";")[0])].join("; ")).get(`${url.pathname}${url.search}`);
  const tiktokFirst = await start("Connect TikTok");
  check("connecting asks TikTok for the three read-only permissions, with no secret in the address", tiktokFirst.to.searchParams.get("scope") === "user.info.basic,user.info.stats,video.list" && tiktokFirst.to.searchParams.get("redirect_uri") === `${origin}${connection}/return` && tiktokFirst.to.searchParams.get("response_type") === "code" && !tiktokFirst.to.href.includes("secret"));
  check("the value that ties the sign-in to this browser is long, private and short-lived", /^sde_tiktok_state_[0-9a-f]{16}=[\w-]{43};/.test(tiktokFirst.state) && /HttpOnly/i.test(tiktokFirst.state) && /SameSite=lax/i.test(tiktokFirst.state) && /Max-Age=600/i.test(tiktokFirst.state));
  const tokenRequests = () => standIns.tiktokRequests.filter((request) => request.url.endsWith("/token/")).length;
  const forged = new URL(tiktokFirst.back);
  forged.searchParams.set("state", "someone-elses");
  const refused = [await comeBack(tiktokFirst.back, undefined), await comeBack(forged, tiktokFirst.state)];
  check("a sign-in that wasn't started in this browser connects nothing and isn't sent to TikTok", refused.every((response) => response.headers.get("location")?.endsWith("?notice=mismatch")) && tokenRequests() === 0 && (await one("SELECT 1 FROM tiktok_connection")) === undefined);
  const said = async (query) => (await comeBack(new URL(`${tiktokFirst.back.origin}${tiktokFirst.back.pathname}?state=${tiktokFirst.back.searchParams.get("state")}&${query}`), tiktokFirst.state)).headers.get("location");
  check("saying no on TikTok, or TikTok refusing, connects nothing", (await said("error=access_denied"))?.endsWith("?notice=cancelled") && (await said("error=invalid_scope"))?.endsWith("?notice=refused") && tokenRequests() === 0);
  standIns.settings.tiktok = "down";
  check("TikTok being down connects nothing", (await comeBack(tiktokFirst.back, tiktokFirst.state)).headers.get("location")?.endsWith("?notice=failed") && (await one("SELECT 1 FROM tiktok_connection")) === undefined);
  standIns.settings.tiktok = "ok";
  const finished = await comeBack(tiktokFirst.back, tiktokFirst.state);
  check("coming back from TikTok connects the account, clears the value, and leaves no code in the address", finished.headers.get("location")?.endsWith(`${connection}?notice=connected`) && finished.headers.getSetCookie().some((value) => /^sde_tiktok_state_[0-9a-f]{16}=;/.test(value)) && (await one("SELECT 1 FROM tiktok_connection")) !== undefined);
  check("the same code can't be used again", (await comeBack(tiktokFirst.back, tiktokFirst.state)).headers.get("location")?.endsWith("?notice=refused"));
  const connectedPage = await page(`${connection}?notice=connected`);
  check("the connection page shows which account it is, and no token", connectedPage.includes("Shop Stand-in") && connectedPage.includes("TikTok is connected.") && connectedPage.includes("Connect again") && !connectedPage.includes("functional-test-tiktok"));
  check("the Connect button waits for the page's script, and says what is needed without it", /<button[^>]*disabled=""[^>]*>Connect TikTok<\/button>/.test(ownerPage) && ownerPage.includes("Turn on JavaScript to connect TikTok"));
  // Connecting again starts a fresh read, so the states below aren't hidden by kept numbers.
  const tiktokAgain = await start("Connect again");
  const tiktokTab = await start("Connect again");
  const bothTabs = [tiktokAgain.state, tiktokTab.state];
  const stray = await comeBack(new URL(`${tiktokAgain.back.origin}${tiktokAgain.back.pathname}?code=x&state=x`), bothTabs);
  check("a return that matches nothing leaves the sign-ins under way alone", stray.headers.get("location")?.endsWith("?notice=mismatch") && stray.headers.getSetCookie().length === 0);
  const tabs = [await comeBack(tiktokTab.back, bothTabs), await comeBack(tiktokAgain.back, bothTabs)].map((response) => response.headers.get("location"));
  check("with two tabs, each return is matched to its own sign-in", tabs.every((location) => location?.endsWith("?notice=connected")), JSON.stringify(tabs));
  for (const state of ["down", "approval", "expired"]) {
    standIns.settings.tiktok = state;
    await runOut();
    tiktok[state] = await text(await mia.get("/admin/marketing"));
  }
  check("TikTok being down, needing approval and having expired each say so", tiktok.down.includes("TikTok&#x27;s numbers couldn&#x27;t be loaded") && tiktok.approval.includes("TikTok needs to approve this") && tiktok.expired.includes("TikTok&#x27;s connection has expired"));
  check("the board and Instagram still work when TikTok doesn't", Object.values(tiktok).every((html) => html.includes("By month") && html.includes("New video") && html.includes("98,765")));
  check("TikTok's own error text isn't shown, and no numbers are made up", Object.values(tiktok).every((html) => !html.includes("stand-in detail") && !html.includes("Likes on all videos")));
  const tiktokBefore = standIns.tiktokRequests.length;
  await jenny.get("/admin/marketing");
  await visitor.get("/admin/marketing");
  check("production staff and visitors cause no request to TikTok", standIns.tiktokRequests.length === tiktokBefore);
  standIns.settings.tiktok = "ok";
  const tiktokNumbers = await text(await mia.get("/admin/marketing"));
  const signIns = standIns.tiktokRequests.filter((request) => request.url.endsWith("/token/") && request.body.includes("grant_type=refresh_token"));
  check("after TikTok replaces the refresh token, the site signs in with the new one", tiktokNumbers.includes("Shop Stand-in") && signIns.length > 0);
  check("TikTok's totals and newest videos show, a zero as 0 and a missing one as no figure", ["2,468", "13,579", ">0</dd>", "No figure", "Made-up cap video", "86,420", "75,319", "https://www.tiktok.com/@shop.stand.in/video/7000000000000000002"].every((part) => tiktokNumbers.includes(part)));
  check("TikTok's numbers are called totals to date, not 28 days", tiktokNumbers.includes("Shop Stand-in · totals to date") && tiktokNumbers.includes("not figures for a period"));
  const savedTikTok = await one("SELECT * FROM tiktok_connection");
  check("TikTok's tokens are saved encrypted, kept out of addresses, and never reach the browser", savedTikTok.tokens.length > 50 && !JSON.stringify(savedTikTok).includes("functional-test") && standIns.tiktokRequests.every((request) => !/access-|refresh-|secret|code\*/.test(request.url)) && ![...Object.values(tiktok), tiktokNumbers].some((html) => html.includes("functional-test-tiktok")));
  const tiktokLoaded = standIns.tiktokRequests.length;
  standIns.settings.tiktok = "down";
  check("TikTok's numbers are kept for a while too", (await text(await maria.get("/admin/marketing"))).includes("86,420") && standIns.tiktokRequests.length === tiktokLoaded);

  const disconnect = async () => (await submit(connection, "Disconnect")).location;
  check("disconnecting when TikTok is down still forgets the connection, and says TikTok didn't confirm", (await database.query("UPDATE tiktok_connection SET access_until = now() + interval '1 hour'")) && (await disconnect())?.endsWith("?notice=disconnected-here") && (await one("SELECT 1 FROM tiktok_connection")) === undefined);
  standIns.settings.tiktok = "ok";
  const tiktokLast = await start("Connect TikTok");
  await comeBack(tiktokLast.back, tiktokLast.state);
  await database.query("ALTER TABLE tiktok_connection RENAME TO tiktok_connection_away");
  let without;
  try {
    without = await text(await mia.get("/admin/marketing"));
  } finally {
    await database.query("ALTER TABLE tiktok_connection_away RENAME TO tiktok_connection");
  }
  check("a database problem with TikTok's row leaves the board and Instagram up", without.includes("TikTok&#x27;s numbers couldn&#x27;t be loaded") && without.includes("By month") && without.includes("98,765"));

  await database.query("BEGIN");
  await database.query("SELECT 1 FROM tiktok_connection FOR UPDATE");
  const revokes = () => standIns.tiktokRequests.filter((request) => request.url.endsWith("/revoke/"));
  const revokesBefore = revokes().length;
  let stuck;
  try {
    stuck = await disconnect();
  } finally {
    await database.query("ROLLBACK");
  }
  check("when the saved tokens can't be removed, the page doesn't say disconnected", stuck?.endsWith("?notice=still-connected") && revokes().length === revokesBefore && (await one("SELECT 1 FROM tiktok_connection")) !== undefined, String(stuck));

  // A sign-in finishes in another tab while TikTok is still answering the disconnect.
  const during = await start("Connect again");
  standIns.settings.tiktokRevokeDelay = 1500;
  const slow = disconnect();
  while (revokes().length === revokesBefore) await new Promise((resolve) => setTimeout(resolve, 20));
  const meanwhile = await comeBack(during.back, during.state);
  const slowEnded = await slow;
  standIns.settings.tiktokRevokeDelay = 0;
  check("disconnecting leaves alone a sign-in that finishes meanwhile", meanwhile.headers.get("location")?.endsWith("?notice=connected") && slowEnded?.endsWith("?notice=disconnected") && (await one("SELECT 1 FROM tiktok_connection")) !== undefined && (await text(await mia.get("/admin/marketing"))).includes("Shop Stand-in"), String(slowEnded));

  standIns.settings.tiktokRevoke = "<html>";
  check("an answer that confirms nothing isn't taken as disconnected at TikTok", (await disconnect())?.endsWith("?notice=disconnected-here"));
  standIns.settings.tiktokRevoke = "";
  const fourth = await start("Connect TikTok");
  await comeBack(fourth.back, fourth.state);

  // Another server is refreshing: this one has to wait for the row, or both would use the same refresh token.
  await runOut();
  await database.query("BEGIN");
  await database.query("SELECT 1 FROM tiktok_connection FOR UPDATE");
  const grantsBefore = tokenRequests();
  const waiting = mia.get("/admin/marketing");
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const grantsWhileLocked = tokenRequests() - grantsBefore;
  await database.query("ROLLBACK");
  check("a refresh waits for the one another server is making", (await text(await waiting)).includes("Shop Stand-in") && grantsWhileLocked === 0 && tokenRequests() - grantsBefore === 1, `${grantsWhileLocked} while locked`);

  // A new connection, so nothing is kept and the page has to ask TikTok, which takes its time.
  const fifth = await start("Connect again");
  await comeBack(fifth.back, fifth.state);
  standIns.settings.tiktokDelay = 3000;
  const askedAt = Date.now();
  let early = "";
  let buttonsAfter = null;
  for await (const chunk of (await as(ownerCookie).get(connection)).body.pipeThrough(new TextDecoderStream())) {
    early += chunk;
    if (buttonsAfter === null && /<button[^>]*>Disconnect<\/button>/.test(early)) buttonsAfter = Date.now() - askedAt;
  }
  const openedAfter = Date.now() - askedAt;
  standIns.settings.tiktokDelay = 0;
  check("the connection page shows its buttons before TikTok answers", buttonsAfter !== null && buttonsAfter < 2000 && openedAfter >= 2900 && early.includes("Shop Stand-in"), `${buttonsAfter} ms of ${openedAfter} ms`);

  // Two presses at once, and TikTok refuses. Whichever page the owner ends on has to say what to do.
  standIns.settings.tiktokRevoke = "<html>";
  const pressed = (await Promise.all([disconnect(), disconnect()])).map((location) => location?.split("?notice=")[1]).sort();
  standIns.settings.tiktokRevoke = "";
  const advice = await Promise.all(pressed.map((notice) => page(`${connection}?notice=${notice}`)));
  check("pressing Disconnect twice never hides that TikTok didn't confirm", pressed.join() === "already-disconnected,disconnected-here" && advice.every((html) => html.includes("also remove the app") || html.includes("Also remove the app")), pressed.join());

  const sixth = await start("Connect TikTok");
  await comeBack(sixth.back, sixth.state);
  check("a connected page never says it is disconnected", !/disconnected\.|nothing left to disconnect/.test(await page(`${connection}?notice=disconnected`)) && !(await page(`${connection}?notice=already-disconnected`)).includes("nothing left to disconnect"));
  const disconnectForm = formOn(await page(connection), "Disconnect");
  const ended = await disconnect();
  check("disconnecting tells TikTok, forgets the tokens, and the numbers stop showing at once", ended?.endsWith("?notice=disconnected") && standIns.tiktokRequests.at(-1).url === "/tiktok/v2/oauth/revoke/" && (await one("SELECT 1 FROM tiktok_connection")) === undefined && (await text(await mia.get("/admin/marketing"))).includes("TikTok isn&#x27;t connected yet"));

  const again = await as(ownerCookie).post(connection, disconnectForm);
  check("disconnecting a second time says it was already done", again.headers.get("location")?.endsWith("?notice=already-disconnected"));

  // --- Adding and moving ------------------------------------------------------------------------------
  const add = async (fields) => {
    const form = formOn(await text(await mia.get("/admin/marketing/new")), "Add video");
    for (const [name, value] of Object.entries(fields)) form.set(name, value);
    return mia.post("/admin/marketing/new", form);
  };
  const bad = await text(await add({ title: "Bad link", link: "javascript:alert(1)" }));
  check("a link that isn't a web address is refused", bad.includes("full web address") && (await video("Bad link")) === undefined);
  await add({ title: "Puff test", link: "https://example.test/puff", month: "2099-01", people: "JR, Mia", platforms: "Instagram" });
  const added = await video("Puff test");
  check("a video is added, not started, with who added it", added?.status === "not-started" && added.month === "2099-01" && added.people.join() === "JR,Mia" && added.updated_by === "Mia Marketing", JSON.stringify(added));
  const path = "/admin/marketing?month=2099-01";
  const move = async (client = mia) => client.post(path, formOn(await text(await mia.get(path)), "Move Puff test"));
  const stages = [];
  for (let step = 0; step < 4; step += 1) {
    await move();
    stages.push((await video("Puff test")).status);
  }
  check("the card's button moves it one stage at a time", stages.join() === "filming,editing,scheduled,posted", stages.join());
  const posted = await video("Puff test");
  check("posting fills in the date", /^\d{4}-\d{2}-\d{2}$/.test(posted.posted_on ?? ""), String(posted.posted_on));
  check("a posted video counts in the month it went out", (await text(await mia.get(`/admin/marketing?month=${posted.posted_on.slice(0, 7)}`))).includes("Puff test") && !(await text(await mia.get(path))).includes("Puff test"));

  // --- Due dates, who has it, and time in stage ----------------------------------------------------------
  await add({ title: "Late one", month: "2020-01", due: "2020-01-15", assignedTo: "mia marketing" });
  await add({ title: "On time", month: "2099-02", due: "2099-02-10" });
  const lateOne = await video("Late one");
  check("a video keeps its due date, and the assigned name as the login has it", lateOne.due_on === "2020-01-15" && lateOne.assigned_to === "Mia Marketing" && lateOne.stage_exact === true, JSON.stringify(lateOne));
  const lateBoard = await text(await mia.get("/admin/marketing?month=late"));
  check("late videos show together from any month, marked late", lateBoard.includes("Late one") && lateBoard.includes("· late") && !lateBoard.includes("On time"));
  const mine = await text(await mia.get("/admin/marketing?month=all&assigned=Mia+Marketing"));
  const nobodys = await text(await mia.get("/admin/marketing?month=all&assigned=-"));
  check("the board filters by who it is assigned to, or nobody", mine.includes("Late one") && !mine.includes("On time") && nobodys.includes("On time") && !nobodys.includes("Late one"));
  await database.query("UPDATE marketing_videos SET stage_since = now() - interval '5 days' WHERE title = 'Late one'");
  const saveLate = async (status) => {
    const fields = formOn(await text(await mia.get(`/admin/marketing/${lateOne.id}`)), "Planned month");
    if (status) fields.set("status", status);
    await mia.post(`/admin/marketing/${lateOne.id}`, fields);
    return text(await mia.get(`/admin/marketing/${lateOne.id}`));
  };
  check("saving without changing the stage keeps its time in the stage", (await saveLate()).includes("5 days in this stage"));
  check("changing the stage starts the count again", (await saveLate("filming")).includes("In this stage since today"));
  await database.query("DELETE FROM marketing_videos WHERE title IN ('Late one', 'On time')");

  const edit = `/admin/marketing/${posted.id}`;
  const form = formOn(await text(await mia.get(edit)), "Date posted");
  form.set("status", "editing");
  form.delete("postedOn");
  form.set("caption", "Same day!");
  await mia.post(edit, form);
  const back = await video("Puff test");
  check("editing can take it back to an earlier stage, which clears the date", back.status === "editing" && back.posted_on === null && back.month === "2099-01" && back.caption === "Same day!", JSON.stringify(back));
  const asJenny = formOn(await text(await mia.get(path)), "Move Puff test");
  await jenny.post(path, asJenny);
  await visitor.post(path, asJenny);
  check("the same button pressed with a production login, or none, changes nothing", (await video("Puff test")).status === "editing");

  // --- The sheet ---------------------------------------------------------------------------------------
  const csv = ["r,video links,Style,Actors ,Status,Date Posted,Platforms,Bottom captions,on screen captions", '"OLDER POSTS  —  add the date",,,,,,,,', "Old hat,,BTS,JR,Posted. ,,YT,,", "🎄  DECEMBER 2098,,,,,,,,", 'Puff again,https://example.test/puff,,,Filming,,,,', '"Quick, stitch",https://example.test/quick,Trendy,"JR, Mia",schedule post,,"Instagram, Tiktok",,', ",https://example.test/untitled,,,,,,,"].join("\r\n");
  const bring = async (content) => {
    const upload = formOn(await text(await mia.get("/admin/marketing/import")), "Planner tab");
    upload.set("file", new Blob([content], { type: "text/csv" }), "planner.csv");
    return text(await mia.post("/admin/marketing/import", upload));
  };
  const first = await bring(csv);
  const quick = await video("Quick, stitch");
  check("the planner comes in under its months, and a video already here stays as it is", first.includes("3 added, 1 already here") && quick?.month === "2098-12" && quick.status === "scheduled" && quick.stage_exact === false && quick.platforms.join() === "Instagram,TikTok" && (await video("Old hat")).month === null && (await video("Puff test")).status === "editing", JSON.stringify(quick));
  check("importing the same tab again adds nothing", (await bring(csv)).includes("0 added") && (await one("SELECT count(*)::int AS n FROM marketing_videos")).n === 4);
  check("a file that isn't the planner is refused", (await bring("Date,Occasion\n1,2")).includes("have the planner"));

  // --- Deleting ----------------------------------------------------------------------------------------
  const remove = formOn(await text(await mia.get(edit)), "Yes, delete");
  await mia.post(edit, remove);
  check("deleting needs the box ticked", (await video("Puff test")) !== undefined);
  remove.set("confirm", "yes");
  await mia.post(edit, remove);
  check("a ticked delete removes the video, and its page is gone", (await video("Puff test")) === undefined && (await mia.get(edit)).status === 404);
}
