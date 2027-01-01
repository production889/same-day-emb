// Functional checks for CSV imports of count sheets (/admin/inventory/import). Called by inventory.mjs with
// the owner's helpers, a production login (Jenny) and a front-office login (Maria). Made-up rows only.
import { randomUUID } from "node:crypto";

const HEADER = "source_ref,category,style,brand,color,size,qty,condition,location,use_for,notes,hold";

export async function runInventoryImportChecks({ jenny, maria, check, page: rawPage, post, formOn, one, database }) {
  // React marks the joins between pieces of text with <!-- -->; take them out so text reads as on screen.
  const page = async (path) => (await rawPage(path)).replace(/<!-- -->/g, "");
  await database.query("DELETE FROM inventory_changes; DELETE FROM inventory_items; DELETE FROM inventory_imports");
  const count = async (sql, params = []) => (await one(`SELECT count(*)::int AS n FROM (${sql}) AS rows`, params)).n;
  const items = () => count("SELECT 1 FROM inventory_items");
  const fill = (fields, values) => {
    for (const [name, value] of Object.entries(values)) fields.set(name, value);
    return fields;
  };
  const idFrom = (location) => location?.match(/\/admin\/inventory\/import\/([0-9a-f-]{36})/)?.[1] ?? null;
  /** Posts the import page's form with a file, as a browser does when one is chosen. */
  const upload = async (csv, name = "sheets.csv", as = { page, post }) => {
    const fields = formOn(await as.page("/admin/inventory/import"), "Preview");
    if (fields === null) return null;
    fields.set("file", new Blob([csv], { type: "text/csv" }), name);
    return as.post("/admin/inventory/import", fields);
  };

  // What is already in Inventory: one row on the shelves, one removed, and one entered by hand from a sheet.
  const seed = async (id, values, removed = false) =>
    database.query(
      `INSERT INTO inventory_items (id, category, style, brand, color, size, qty, condition, location, notes, counted_by, removed_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'new', $8, $9, 'Owner', ${removed ? "now()" : "NULL"})`,
      [id, ...values],
    );
  const onShelf = randomUUID();
  const removedRow = randomUUID();
  await seed(onShelf, ["Polo", "EX-200", "Sample Co", "Green", "M", 2, "Box 5", null]);
  await seed(removedRow, ["Hoodie", "EX-300", "Sample Co", "Gray", "L", 1, "Box 6", null], true);
  await seed(randomUUID(), ["Tote", null, null, "Pink", "One size", 1, "Box 7", "From count sheet SYN-7 row 99"]);

  const list = await page("/admin/inventory");
  check("Inventory links to the CSV import", list.includes('href="/admin/inventory/import"'));
  const importPage = await page("/admin/inventory/import");
  check("the import page explains the file and holds", importPage.includes("Import count sheets") && importPage.includes("source_ref") && importPage.includes("never") && importPage.includes("Not recorded"));

  // Who can use it: the office yes, production staff no.
  check("the front office can open the import page", (await maria.get("/admin/inventory/import")).status === 200);
  check("production staff are sent away from the import page", (await jenny.get("/admin/inventory/import")).headers.get("location") === "/admin/inbox");
  const jennyFields = formOn(importPage, "Preview");
  jennyFields.set("file", new Blob([`${HEADER}\nJ1,Shirt,,G,Black,L,1,New,Box 1,,,`], { type: "text/csv" }), "j.csv");
  await jenny.post("/admin/inventory/import", jennyFields);
  check("production staff can't preview an import by posting the form", (await count("SELECT 1 FROM inventory_imports")) === 0);

  // A file that can't be read is refused before anything is stored.
  const bad = await upload("category,color\nShirt,Black");
  check("a file without the needed columns is refused and says why", bad.headers.get("location")?.includes("error=missing-columns") && (await page(bad.headers.get("location"))).includes("must name these columns") && (await count("SELECT 1 FROM inventory_imports")) === 0);
  check("a file with an unclosed quote is refused", (await upload(`${HEADER}\n"SYN-1 row 1,Shirt`)).headers.get("location")?.includes("error=bad-quotes"));
  // Saved by a spreadsheet as Windows-1252, "Ø" is one byte (0xD8) that isn't UTF-8: refused, not stored as "�".
  const latin1 = Buffer.concat([Buffer.from(`${HEADER}\nSYN-1 row 1,Shirt,EX-10`), Buffer.from([0xd8]), Buffer.from(",G,Black,L,1,New,Box 1,,,")]);
  const notUtf8 = await upload(latin1);
  check("a file that isn't UTF-8 is refused and says how to save it", notUtf8.headers.get("location")?.includes("error=not-utf8") && (await page(notUtf8.headers.get("location"))).includes("CSV UTF-8") && (await count("SELECT 1 FROM inventory_imports")) === 0);

  const csv = [
    HEADER,
    "SYN-1 row 1,SHIRT,EX-100,Example Brand,BLK,L,4,New,box #1,,From count sheet SYN-1 row 1,",
    "SYN-1 row 2,Shirt,EX-100,Example Brand,Black,XL,0,New,Box 1,,written zero,",
    "SYN-1 row 3,Hoodie,,Example Brand,Gray,NO SIZE,3,Not recorded,Box 2,,condition blank on sheet,",
    "SYN-1 row 4,Tote,,,Pink,N/A,1,Damaged,Box 2,,,",
    "SYN-1 row 5,Shirt,EX-400,Example Brand,Black,YOUTH M,2,New,Box 2,,,",
    "SYN-1 row 6,Shirt,EX-100,Example Brand,Black,S,,New,Box 1,,,",
    "SYN-1 row 7,Shirt,EX-100,Example Brand,Black,M,2,,Box 1,,,",
    "SYN-1 row 8,Shirt,EX-500,Example Brand,BLACK WASHED,L,2,New,Box 3,,,",
    "SYN-1 row 9,Shirt,(arrow from EX-100 on row 1),Example Brand,Black,2XL,1,New,Box 1,,,",
    "SYN-1 row 10,Polo,EX-600,Sample Co,Red,L,3,New,Box 4,,,",
    "SYN-1 row 11,polo,ex-600,sample co,red,l,3,New,box 4,,,",
    "SYN-1 row 12,Polo,EX-200,Sample Co,Green,M,2,New,Box 5,,,",
    "SYN-1 row 13,Hoodie,EX-300,Sample Co,Gray,L,1,New,Box 6,,,",
    "SYN-7 row 99,Tote,,,Pink,One size,1,New,Box 8,,,",
    "SYN-1 row 15,Shirt,EX-700,Example Brand,White,M,5,New,Box 3,,,possible recount",
  ].join("\n");
  const before = await items();
  const previewed = await upload(csv);
  const importId = idFrom(previewed.headers.get("location"));
  const preview = importId ? await page(`/admin/inventory/import/${importId}`) : "";
  check("a preview is stored and nothing is put on the shelves", importId !== null && (await items()) === before && (await one("SELECT status FROM inventory_imports WHERE id = $1", [importId]))?.status === "previewed");
  check("the preview shows ready and held totals", preview.includes("5 rows · 10 pieces") && preview.includes("1 Not recorded · 1 at 0") && preview.includes("10 rows · 20 pieces"), preview.match(/Ready to save[\s\S]{0,900}/)?.[0].replace(/<[^>]+>/g, " "));
  const held = preview.slice(preview.indexOf('id="held-heading"'));
  check(
    "unclear quantities, blank conditions, conflicts, arrows and possible duplicates are held with reasons",
    ["Quantity blank", "Condition blank", "mentions washed", "arrow, ditto mark", "another row of the file", "already on the shelves", "a removed row", "already in Inventory", "File says: possible recount"].every((reason) => held.includes(reason)),
  );
  check("a held row that may repeat one in Inventory links to it", held.includes(`/admin/inventory/${onShelf}`) && held.includes(`/admin/inventory/${removedRow}`) && held.includes("See the removed row"));

  // Saving needs the tick and the counts the person saw.
  const saveForm = () => formOn(preview, "Save 5 rows");
  const unticked = await post(`/admin/inventory/import/${importId}`, saveForm());
  check("saving without ticking that the rows were checked saves nothing", unticked.headers.get("location")?.includes("error=not-checked") && (await items()) === before);
  const wrongCounts = await post(`/admin/inventory/import/${importId}`, fill(saveForm(), { checked: "on", rows: "6" }));
  check("saving with counts that differ from the preview saves nothing", wrongCounts.headers.get("location")?.includes("error=counts-differ") && (await items()) === before);

  // Someone adds a matching row after the preview: the whole save stops and nothing is written.
  const late = randomUUID();
  await seed(late, ["Shirt", "EX-400", "Example Brand", "Black", "Youth M", 9, "Box 2", null]);
  const changed = await post(`/admin/inventory/import/${importId}`, fill(saveForm(), { checked: "on" }));
  check("when Inventory changes after the preview, nothing is saved, not even the rows that still fit", changed.headers.get("location")?.includes("error=changed") && (await items()) === before + 1 && (await count("SELECT 1 FROM inventory_items WHERE import_id = $1", [importId])) === 0);
  await database.query("DELETE FROM inventory_items WHERE id = $1", [late]);

  const saved = await post(`/admin/inventory/import/${importId}`, fill(saveForm(), { checked: "on" }));
  const rows = (await database.query("SELECT source_ref, category, style, color, size, qty, condition, location, notes FROM inventory_items WHERE import_id = $1 ORDER BY source_ref", [importId])).rows;
  const bySource = Object.fromEntries(rows.map((row) => [row.source_ref, row]));
  check("saving puts exactly the ready rows on the shelves, tied to the import and their source", saved.headers.get("location")?.includes("notice=saved") && rows.length === 5 && (await items()) === before + 5, JSON.stringify(rows.map((row) => row.source_ref)));
  check("saved rows are tidied like the add form and keep their notes", bySource["SYN-1 row 1"]?.color === "Black" && bySource["SYN-1 row 1"].location === "Box 1" && bySource["SYN-1 row 1"].notes === "From count sheet SYN-1 row 1");
  check("a written 0 is saved as 0", bySource["SYN-1 row 2"]?.qty === 0 && bySource["SYN-1 row 2"].notes === "written zero; Source SYN-1 row 2");
  check("Not recorded, N/A and No size are saved as written", bySource["SYN-1 row 3"]?.condition === "unknown" && bySource["SYN-1 row 3"].size === "No size" && bySource["SYN-1 row 4"]?.size === "N/A");
  check("a size the app rewrites is noted as written", bySource["SYN-1 row 5"]?.size === "Youth M" && bySource["SYN-1 row 5"].notes.includes('size written "YOUTH M"'));
  check("no held row was saved", !rows.some((row) => ["SYN-1 row 6", "SYN-1 row 7", "SYN-1 row 8", "SYN-1 row 9", "SYN-1 row 10", "SYN-1 row 11", "SYN-1 row 12", "SYN-1 row 13", "SYN-7 row 99", "SYN-1 row 15"].includes(row.source_ref)));
  check("each saved row's history says it was imported", (await count("SELECT 1 FROM inventory_changes c JOIN inventory_items i ON i.id = c.item_id WHERE i.import_id = $1 AND c.kind = 'added' AND c.note = 'Imported from sheets.csv'", [importId])) === 5);
  check("imported Not recorded rows show under Needs review", (await page("/admin/inventory?show=review")).includes("Condition not recorded"));

  // No replay: the same preview, the same file, or the same source can't be saved again.
  const replay = await post(`/admin/inventory/import/${importId}`, fill(saveForm(), { checked: "on" }));
  check("saving the same preview again saves nothing", replay.headers.get("location")?.includes("error=already-saved") && (await items()) === before + 5);
  const again = idFrom((await upload(csv)).headers.get("location"));
  const againPage = await page(`/admin/inventory/import/${again}`);
  check("previewing the same file again holds every row it saved", againPage.includes("0 rows · 0 pieces") && againPage.includes("This source reference is already in Inventory"));
  check("a preview with nothing ready offers no save", againPage.includes("Nothing in this file is ready to save") && !againPage.includes("I checked the 0 ready rows"));
  let sameFileRefused = false;
  try {
    await database.query("UPDATE inventory_imports SET status = 'saved' WHERE id = $1", [again]);
  } catch {
    sameFileRefused = true;
  }
  check("the database refuses a second saved import of the same file", sameFileRefused);
  let sourceRefused = false;
  try {
    await database.query("INSERT INTO inventory_items (id, category, color, size, qty, counted_by, source_ref) VALUES ($1, 'Shirt', 'Black', 'L', 1, 'Owner', 'syn-1 ROW 1')", [randomUUID()]);
  } catch {
    sourceRefused = true;
  }
  check("the database refuses a second row with the same source, in any case", sourceRefused);

  // Discard a preview; it can't be saved afterwards.
  const discarded = await post(`/admin/inventory/import/${again}`, formOn(againPage, "Discard preview"));
  check("a preview can be discarded", discarded.headers.get("location")?.includes("notice=discarded") && (await one("SELECT status FROM inventory_imports WHERE id = $1", [again]))?.status === "discarded");

  // Undo: a second import, undone at once; the first, after a recount, is refused.
  const small = idFrom((await upload(`${HEADER}\nSYN-2 row 1,Cap,EX-800,Example Brand,Navy,One size,6,New,Box 9,,,`, "caps.csv")).headers.get("location"));
  const smallPage = await page(`/admin/inventory/import/${small}`);
  await post(`/admin/inventory/import/${small}`, fill(formOn(smallPage, "Save 1 rows"), { checked: "on" }));
  const undoForm = (html) => formOn(html, "Undo import");
  const unconfirmed = await post(`/admin/inventory/import/${small}`, undoForm(await page(`/admin/inventory/import/${small}`)));
  check("undo needs a tick", unconfirmed.headers.get("location")?.includes("error=not-confirmed") && (await one("SELECT removed_at FROM inventory_items WHERE import_id = $1", [small]))?.removed_at === null);
  const undone = await post(`/admin/inventory/import/${small}`, fill(undoForm(await page(`/admin/inventory/import/${small}`)), { confirm: "on" }));
  check(
    "an import can be undone: its rows leave the shelves and keep their history",
    undone.headers.get("location")?.includes("notice=undone") && (await one("SELECT removed_at FROM inventory_items WHERE import_id = $1", [small]))?.removed_at !== null && (await count("SELECT 1 FROM inventory_changes c JOIN inventory_items i ON i.id = c.item_id WHERE i.import_id = $1 AND c.kind = 'removed'", [small])) === 1,
  );
  const recountedId = (await one("SELECT id::text FROM inventory_items WHERE import_id = $1 AND source_ref = 'SYN-1 row 1'", [importId])).id;
  const itemPage = await page(`/admin/inventory/${recountedId}`);
  await post(`/admin/inventory/${recountedId}`, fill(formOn(itemPage, "Save count"), { qty: "3", reason: "recounted" }));
  const refused = await post(`/admin/inventory/import/${importId}`, fill(undoForm(await page(`/admin/inventory/import/${importId}`)), { confirm: "on" }));
  check("an import whose rows were recounted since can't be undone, and nothing is removed", refused.headers.get("location")?.includes("error=changed-since") && (await count("SELECT 1 FROM inventory_items WHERE import_id = $1 AND removed_at IS NULL", [importId])) === 5);

  // Production staff can't save, discard or undo by posting the forms either.
  const open = idFrom((await upload(`${HEADER}\nSYN-3 row 1,Cap,EX-900,Example Brand,Red,One size,2,New,Box 9,,,`, "red-caps.csv")).headers.get("location"));
  const openPage = await page(`/admin/inventory/import/${open}`);
  await jenny.post(`/admin/inventory/import/${open}`, fill(formOn(openPage, "Save 1 rows"), { checked: "on" }));
  await jenny.post(`/admin/inventory/import/${importId}`, fill(undoForm(await page(`/admin/inventory/import/${importId}`)), { confirm: "on" }));
  check("production staff can't save or undo an import by posting the forms", (await one("SELECT status FROM inventory_imports WHERE id = $1", [open]))?.status === "previewed" && (await count("SELECT 1 FROM inventory_items WHERE import_id = $1", [open])) === 0 && (await one("SELECT status FROM inventory_imports WHERE id = $1", [importId]))?.status === "saved");
  const mariaSaved = await maria.post(`/admin/inventory/import/${open}`, fill(formOn(openPage, "Save 1 rows"), { checked: "on" }));
  check("the front office can save an import", mariaSaved.headers.get("location")?.includes("notice=saved") && (await count("SELECT 1 FROM inventory_items WHERE import_id = $1", [open])) === 1);
}
