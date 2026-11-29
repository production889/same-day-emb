// Prints the quotes saved by the chat. Run from the project folder:  npm run quotes
import { existsSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const file = path.join(process.cwd(), "data", "sde.db");
if (!existsSync(file)) {
  console.log("No database yet. Finish one chat on the site first.");
  process.exit(0);
}

const db = new DatabaseSync(file, { readOnly: true });
const rows = db
  .prepare(
    `SELECT substr(updated_at, 1, 16) AS updated, status, customer_name AS name,
            coalesce(customer_email, customer_phone) AS contact, quantity AS qty, product,
            garment_color AS color, decoration_method AS method, requested_date AS needed,
            printf('$%.2f - $%.2f', total_low, total_high) AS estimate
       FROM quotes ORDER BY updated_at DESC LIMIT 50`,
  )
  .all();

if (rows.length === 0) console.log("No quotes saved yet.");
else console.table(rows.map((row) => ({ ...row })));
