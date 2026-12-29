# Inventory: the shop's own shelves

`/admin/inventory` is the paper **Inventory Count Sheet** in Same Day OS: garments and other blanks the shop
already has, counted by hand. Code: `src/domain/inventory.ts` (rules, unit-tested), `src/server/inventory-db.ts`
(database, checks who is asking), `src/app/admin/inventory`.

It is **not supplier stock.** The Blanks page shows what S&S has in its warehouses, read live from S&S and never
stored. Inventory never calls S&S and stores no cost or price. A row with a style number links to the S&S
lookup for comparison, and that's the only connection.

## Who can use it

The office (owner and front office), the same as Blanks. Production staff, digitizers and marketing are sent
to their own page, and their posts to the forms are refused.

## How the sheet maps to a row

One row is one style, color and size in one place, like one line of the sheet. The same item in two boxes is
two rows (as on the sticky note for boxes 26 and 18).

| Sheet column | Field | Tidied as |
| --- | --- | --- |
| Category | `category` | "LONGSLEEVE" → "Long sleeve". Sheet categories are offered as suggestions. |
| Item / Product | `style` | Style numbers in capitals with the slashed zero read as 0 ("ST35Ø" → "ST350"). Descriptions ("heavy blend", "core cotton") kept as typed. |
| Brand | `brand` | One spelling per brand ("PORT & CO" → "Port & Company", "SPORTTEK" → "Sport-Tek", "LA APPAREL" → "Los Angeles Apparel"). "No tag" or "None" → no brand. |
| Color | `color` | "BLK" → "Black", "SPEC RED" → "Speckle red". |
| Size | `size` | "XXL" → "2XL", "YOUTH S" → "Youth S", "LADIES M" / "WOMEN M" → "Women's M", "18M", "OS" → "One size". "N/A" and "No size" are kept as written, not turned into One size. A size with no rule ("YOUTH", "12-18M") is kept as typed, in capitals. |
| Qty | `qty` | A whole number from 0 up. 0 shows as "Ran out". |
| Condition | `condition` | New, Washed, Damaged or Not recorded. The sheets wrote "Washed" in the notes. Here it's a condition. Use Not recorded when the sheet's condition is blank or unreadable: the row is never counted as New and shows under Needs review ("Condition not recorded"). The add form still starts on New, so pick Not recorded on purpose. |
| Location / Shelf | `location` | "box #21", "BOX 21" → "Box 21". Other places ("Display") kept as typed. The page groups rows by box, in number order. |
| Use For | `use_for` | Free text (blank on every sheet so far). |
| Notes / Needs Review? | `notes`, `flagged` | Notes as typed. "Needs review" is ticked by hand for damaged, customer-owned or unsure items. |

The sheet's habits map to these features:

- **Arrow "same as above":** after adding a row, the form starts from that item with size and count empty.
- **Crossed-out line:** **Remove row**. The row leaves the shelves but keeps its history, and can be put back.
- **Recount:** type the new count in the list and save, or use the item's page and pick *Recounted*,
  *Used on a job* or *Received*, with a note.

On a phone each row is a card with its own count box, so a box can be recounted standing at the shelf. After
saving, the page comes back to the same row and marks it saved. After adding a row it opens on the add form.

## Needs review

A row is listed under **Needs review** when any of these is true:

- It's marked by hand.
- It's damaged.
- Its condition is Not recorded.
- It has no style number, only a description (the sheets' "No product #" / "Can't find #").
- It has no brand ("No tag").
- It has no box.

## History

Every change goes in `inventory_changes`: added, recounted, used, received, details changed, removed and put
back. Each entry records the count before and after, who made it and when. Rows in `inventory_items` are never
deleted.

## Importing count sheets (CSV)

`/admin/inventory/import` takes a CSV file (or pasted text) of count-sheet rows. The office only, like the
rest of Inventory; production staff are sent to the inbox and can't post the forms.

Columns: `source_ref, category, style, brand, color, size, qty, condition, location, use_for, notes, hold`.
`source_ref`, `category`, `color`, `size`, `qty` and `condition` are required. `source_ref` says where the row
came from, for example `IMG_0001 row 4`, and is kept on the saved row and in its notes. A size the form
spells differently (`YOUTH M` becomes `Youth M`) is saved with `size written "YOUTH M"` in the notes.
The file must be UTF-8 (a spreadsheet's "CSV UTF-8"): a file in another encoding is refused, never saved
with letters swapped for `�`.

1. **Preview.** Nothing is saved. The file is read and every row is either ready or held, with its reasons.
   The page shows the ready rows and pieces, how many are Not recorded or at 0, and the held rows.
2. **Held, never guessed.** A row is held when the quantity is blank or not a plain number, the condition is
   blank, unclear or contradicted by the notes (New with "washed", "stained", "damaged" and similar), a value
   is an arrow, ditto mark, `?` or "same as" pointer, a required field is missing, a value is too long, the
   `hold` column says so, the source is repeated, the row repeats another row in the file, or it matches a row
   already in Inventory: on the shelves, removed, or entered before from the same source. A written `0` is
   ready and saved as 0. Held rows are never saved; fix them in the file and import it again.
3. **Save.** The person ticks a box confirming the counts they saw. All ready rows are saved in one
   transaction, or none are: Inventory is locked while they are checked again, and if anything now matches a
   row on the shelves nothing is saved. Each row's history says "Imported from <file>".
4. **No replay.** A preview can be saved once, the same file can be saved once, and a source can be on one
   row only (the database enforces the last two). Importing a saved file again holds every row.
5. **Undo.** A saved import can be undone, with a confirming tick, while none of its rows has been recounted,
   used or edited. The rows are removed (kept, with history, and can be put back), not deleted. After that,
   fix rows one by one.

Previews, with every row and reason, are kept in `inventory_imports`.

## Not done yet

- Nothing from the paper sheets has been entered yet. The transcribed rows are kept outside the repository
  and go in through the import above once the owner has reviewed them.
- Counts don't go down by themselves when a job uses garments, and a job's "Garments in" check doesn't read
  inventory. Both are later steps.
- Thread, backing and other supplies aren't tracked. Only garments and blanks are, like the sheets.
