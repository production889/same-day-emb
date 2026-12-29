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

## Not done yet

- Nothing from the paper sheets has been entered. The handwritten counts need someone to read them; see the
  open questions in the pull request.
- Counts don't go down by themselves when a job uses garments, and a job's "Garments in" check doesn't read
  inventory. Both are later steps.
- Thread, backing and other supplies aren't tracked. Only garments and blanks are, like the sheets.
