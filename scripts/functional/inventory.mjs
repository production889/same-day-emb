// Functional checks for in-house inventory (/admin/inventory). Called by staff.mjs with the owner's helpers,
// a production login (Jenny) and a front-office login (Maria). Made-up rows only.

import { readFile } from "node:fs/promises";

import { runInventoryImportChecks } from "./inventory-import.mjs";

export async function runInventoryChecks({ jenny, maria, check, page, post, formOn, one, database }) {
  await database.query("DELETE FROM inventory_changes; DELETE FROM inventory_items");
  /** The form on `html` that contains every marker, as a browser would post it. */
  const formWith = (html, ...markers) => {
    const form = html.split("<form").slice(1).map((part) => part.split("</form>")[0]).find((part) => markers.every((marker) => part.includes(marker)));
    return form === undefined ? null : formOn(`<form${form}</form>`, markers[0]);
  };
  const fill = (fields, values) => {
    for (const [name, value] of Object.entries(values)) fields.set(name, value);
    return fields;
  };
  const row = { category: "POLY SHIRT", style: "ST35Ø", brand: "sport tek", color: "BLK", size: "xxl", qty: "3", condition: "new", location: "box #8", notes: "" };

  const empty = await page("/admin/inventory");
  check("the office has an Inventory tab, separate from Blanks", empty.includes('href="/admin/inventory"') && empty.includes("Nothing counted yet") && empty.includes("none of it is counted here"));

  // Add one line of the count sheet; it is tidied the way the sheets mean it.
  const added = await post("/admin/inventory", fill(formOn(empty, "Add row"), row));
  const item = await one("SELECT id::text, category, style, brand, color, size, qty, location, counted_by FROM inventory_items");
  check(
    "a count sheet line is added and tidied",
    added.headers.get("location")?.includes("notice=added") && item?.category === "Poly shirt" && item.style === "ST350" && item.brand === "Sport-Tek" && item.color === "Black" && item.size === "2XL" && item.qty === 3 && item.location === "Box 8" && item.counted_by === "Owner",
    JSON.stringify(item),
  );
  check("adding is in the history", (await one("SELECT kind, qty_after FROM inventory_changes WHERE item_id = $1", [item.id]))?.kind === "added");
  const next = await page(added.headers.get("location").split("#")[0]);
  const prefilled = formOn(next, "Add row");
  const addSection = (html) => html.slice(html.indexOf('id="add"'));
  check("on a phone the page opens on the add form, which says it was added", added.headers.get("location").endsWith("#add") && addSection(next).includes("Added. The form below") && !next.slice(0, next.indexOf('id="add"')).includes("Added. The form below"));
  check("the next row starts from the same item, size and count left empty", prefilled?.get("brand") === "Sport-Tek" && prefilled.get("location") === "Box 8" && prefilled.get("size") === "" && prefilled.get("qty") === "");

  const refused = await post("/admin/inventory", fill(formOn(empty, "Add row"), { ...row, qty: "-2" }));
  check("a count that isn't a whole number from 0 up is refused", refused.headers.get("location")?.includes("error=qty") && (await one("SELECT count(*)::int AS n FROM inventory_items")).n === 1);
  check("the add form's own problem is shown on the add form", addSection(await page(refused.headers.get("location").split("#")[0])).includes("The count must be a whole number"));

  // A second row with missing information goes to Needs review.
  await post("/admin/inventory", fill(formOn(empty, "Add row"), { category: "shirt", style: "heavy blend", brand: "NO TAG", color: "white", size: "L", qty: "0", condition: "washed", location: "" }));
  const review = await page("/admin/inventory?show=review");
  check("rows missing a style number, brand or box show under Needs review", review.includes("No style number") && review.includes("No brand / no tag") && review.includes("No box yet") && !review.includes("blanks?q=ST350"));
  check("a row counted at 0 shows as ran out", (await page("/admin/inventory?show=out")).includes("Ran out"));
  // A sheet row whose condition was left blank is entered as Not recorded, never as New, and its size is kept as written.
  check("the add form still starts on New and offers Not recorded", formOn(empty, "Add row")?.get("condition") === "new" && empty.includes('<option value="unknown">Not recorded</option>'));
  await post("/admin/inventory", fill(formOn(empty, "Add row"), { category: "tote", style: "", brand: "gildan", color: "pink", size: "N/A", qty: "2", condition: "unknown", location: "box #3" }));
  await post("/admin/inventory", fill(formOn(empty, "Add row"), { category: "apron", style: "", brand: "gildan", color: "black", size: "NO SIZE", qty: "1", condition: "new", location: "box #3" }));
  const tote = await one("SELECT condition, size FROM inventory_items WHERE category = 'Tote'");
  const apron = await one("SELECT condition, size FROM inventory_items WHERE category = 'Apron'");
  check("a blank condition is saved as not recorded, not as new", tote?.condition === "unknown", JSON.stringify(tote));
  check("N/A and No size are kept as written, not turned into One size", tote?.size === "N/A" && apron?.size === "No size" && apron.condition === "new", JSON.stringify({ tote, apron }));
  const unrecorded = await page("/admin/inventory?show=review");
  check("a row with no recorded condition shows as Not recorded under Needs review", unrecorded.includes("Condition not recorded") && unrecorded.includes(">Not recorded</td>") && unrecorded.includes(">N/A</td>"));
  const toteId = (await one("SELECT id::text FROM inventory_items WHERE category = 'Tote'")).id;
  check("the item page keeps Not recorded selected", (await page(`/admin/inventory/${toteId}`)).includes('<option value="unknown" selected="">Not recorded</option>'));

  // A table made before Not recorded existed: its condition check is widened once, and its rows keep their condition.
  const upgrade = (await readFile(new URL("../../src/server/db.ts", import.meta.url), "utf8")).match(/DO \$\$ BEGIN\n {2}IF NOT EXISTS \(SELECT 1 FROM pg_constraint WHERE conrelid = 'inventory_items'::regclass[\s\S]*?END \$\$;/)?.[0];
  await database.query("UPDATE inventory_items SET condition = 'new' WHERE category IN ('Tote')");
  await database.query("ALTER TABLE inventory_items DROP CONSTRAINT inventory_items_condition_check");
  await database.query("ALTER TABLE inventory_items ADD CONSTRAINT inventory_items_condition_check CHECK (condition IN ('new', 'washed', 'damaged'))");
  const oldConditions = (await database.query("SELECT id::text, condition FROM inventory_items ORDER BY id")).rows;
  await database.query(upgrade ?? "SELECT 1");
  await database.query(upgrade ?? "SELECT 1");
  const keptConditions = (await database.query("SELECT id::text, condition FROM inventory_items ORDER BY id")).rows;
  await database.query("UPDATE inventory_items SET condition = 'unknown' WHERE category = 'Tote'");
  check(
    "an older inventory table is widened to take Not recorded, keeping every row's condition",
    upgrade !== undefined && JSON.stringify(oldConditions) === JSON.stringify(keptConditions) && (await one("SELECT condition FROM inventory_items WHERE category = 'Tote'"))?.condition === "unknown",
  );
  let stillChecked = false;
  try {
    await database.query("UPDATE inventory_items SET condition = 'like new' WHERE category = 'Tote'");
  } catch {
    stillChecked = true;
  }
  check("the widened check still refuses a condition that isn't one of the four", stillChecked);

  const searched = await page("/admin/inventory?q=st350+black");
  check("search finds a row by style and color", searched.includes("blanks?q=ST350") && !searched.includes(">White</td>") && (await page("/admin/inventory")).includes(">White</td>"));
  check("a style number links to the S&S lookup, a description doesn't", (await page("/admin/inventory")).includes('href="/admin/blanks?q=ST350"') && !(await page("/admin/inventory")).includes("blanks?q=heavy"));

  // Recount from the list.
  const list = await page("/admin/inventory");
  const countForm = () => formWith(list, item.id, 'name="qty"');
  const recount = await post("/admin/inventory", fill(countForm(), { qty: "5" }));
  const recounted = await one("SELECT kind, qty_before, qty_after FROM inventory_changes WHERE item_id = $1 AND kind = 'recounted'", [item.id]);
  const backAt = recount.headers.get("location");
  const savedList = await page(backAt.split("#")[0]);
  check(
    "after a recount from the list, the page comes back to that row and marks it saved",
    backAt.endsWith(`#item-${item.id}`) && savedList.includes(`id="item-${item.id}"`) && savedList.includes(">Saved<"),
    backAt,
  );
  check("on a phone each row is a card with its count, beside the table for wider screens", savedList.includes("md:hidden") && savedList.includes("md:table") && (savedList.match(new RegExp(`name="id" value="${item.id}"`, "g")) ?? []).length === 2);
  check("a recount from the list saves and is logged with before and after", recount.headers.get("location")?.startsWith("/admin/inventory?") && recount.headers.get("location").includes("notice=count-saved") && recounted?.qty_before === 3 && recounted.qty_after === 5, JSON.stringify(recounted));

  // On the item page: use some on a job, with a note.
  const itemPath = `/admin/inventory/${item.id}`;
  const itemPage = await page(itemPath);
  check("the item page shows its count, box and history", itemPage.includes("Change the count") && itemPage.includes("Box 8") && itemPage.includes("Recounted"));
  const used = await post(itemPath, fill(formOn(itemPage, "Save count"), { qty: "2", reason: "used", note: "Example Gym job" }));
  const usedRow = await one("SELECT kind, qty_before, qty_after, note FROM inventory_changes WHERE item_id = $1 AND kind = 'used'", [item.id]);
  check("using some on a job lowers the count and records why", used.headers.get("location") === `${itemPath}?notice=count-saved` && usedRow?.qty_before === 5 && usedRow.qty_after === 2 && usedRow.note === "Example Gym job");
  const same = await post(itemPath, fill(formOn(await page(itemPath), "Save count"), { qty: "2" }));
  check("the same count changes nothing", same.headers.get("location")?.includes("count-same") && (await one("SELECT count(*)::int AS n FROM inventory_changes WHERE item_id = $1", [item.id])).n === 3);

  // Fix details, then take it off the shelves and put it back.
  await post(itemPath, fill(formOn(await page(itemPath), "Save details"), { location: "Box 21", notes: "Moved with the polos" }));
  check("details can be fixed, and that is logged", (await one("SELECT location, notes, qty FROM inventory_items WHERE id = $1", [item.id]))?.location === "Box 21" && (await one("SELECT count(*)::int AS n FROM inventory_changes WHERE item_id = $1 AND kind = 'edited'", [item.id])).n === 1);
  await post(itemPath, fill(formOn(await page(itemPath), "Remove row"), { note: "Counted twice" }));
  check("a removed row leaves the shelves but keeps its history", (await one("SELECT removed_at FROM inventory_items WHERE id = $1", [item.id]))?.removed_at !== null && !(await page("/admin/inventory")).includes(item.id) && (await page("/admin/inventory?show=removed")).includes(item.id) && (await page(itemPath)).includes("Counted twice"));
  const blocked = await post("/admin/inventory", fill(countForm(), { qty: "9" }));
  check("a removed row can't be recounted", blocked.headers.get("location")?.includes("error=removed") && (await one("SELECT qty FROM inventory_items WHERE id = $1", [item.id])).qty === 2);
  await post(itemPath, formOn(await page(itemPath), "Put back on the shelves"));
  check("a removed row can be put back", (await one("SELECT removed_at FROM inventory_items WHERE id = $1", [item.id]))?.removed_at === null);
  check("a back address off this page is ignored", (await post("/admin/inventory", fill(formWith(await page("/admin/inventory"), item.id, 'name="qty"'), { qty: "4", back: "https://example.test/" }))).headers.get("location")?.startsWith("/admin/inventory?"));

  // Who can reach it: the front office yes, production staff no, by page or by posting the form.
  check("the front office can open Inventory", (await maria.get("/admin/inventory")).status === 200);
  const jennyPage = await jenny.get("/admin/inventory");
  check("production staff are sent away from Inventory and its items", jennyPage.headers.get("location") === "/admin/inbox" && (await jenny.get(itemPath)).headers.get("location") === "/admin/inbox");
  const before = (await one("SELECT count(*)::int AS n FROM inventory_changes")).n;
  await jenny.post("/admin/inventory", fill(formOn(empty, "Add row"), row));
  await jenny.post("/admin/inventory", fill(formWith(await page("/admin/inventory"), item.id, 'name="qty"'), { qty: "99" }));
  check("production staff can't add or recount by posting the forms", (await one("SELECT count(*)::int AS n FROM inventory_changes")).n === before && (await one("SELECT qty FROM inventory_items WHERE id = $1", [item.id])).qty === 4);

  await runInventoryImportChecks({ jenny, maria, check, page, post, formOn, one, database });
}
