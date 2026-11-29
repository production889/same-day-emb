// Prints the latest quotes from the database. Run from the project folder:  npm run quotes
// Reads DATABASE_URL (and DATABASE_SSL) from .env.local.
import pg from "pg";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.log("DATABASE_URL is not set. Add it to .env.local first.");
  process.exit(1);
}

const host = new URL(connectionString).hostname;
const local = host === "localhost" || host === "127.0.0.1" || host === "::1";
const ssl = local ? false : process.env.DATABASE_SSL === "no-verify" ? { rejectUnauthorized: false } : true;

const client = new pg.Client({ connectionString, ssl });
await client.connect();
try {
  const { rows } = await client.query(
    `SELECT to_char(updated_at AT TIME ZONE 'America/Los_Angeles', 'YYYY-MM-DD HH24:MI') AS updated,
            status, customer_name AS name, coalesce(customer_email, customer_phone) AS contact,
            quantity AS qty, product, garment_color AS color, decoration_method AS method,
            requested_date AS needed,
            CASE WHEN final_total IS NOT NULL THEN '$' || to_char(final_total, 'FM999999990.00') || ' final'
                 WHEN total_low IS NOT NULL THEN '$' || to_char(total_low, 'FM999999990.00') || ' - $' || to_char(total_high, 'FM999999990.00')
            END AS price
       FROM quotes ORDER BY updated_at DESC LIMIT 50`,
  );
  if (rows.length === 0) console.log("No quotes saved yet.");
  else console.table(rows);
} catch (error) {
  // Table missing means the site has not handled a chat against this database yet.
  console.log(error?.code === "42P01" ? "No quotes yet. Finish one chat on the site first." : `Could not read quotes: ${error?.message}`);
} finally {
  await client.end();
}
