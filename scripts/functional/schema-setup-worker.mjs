// One stand-in for a freshly started server instance, run by schema-setup.mjs with DATABASE_URL set to the
// local test database. Each "go" from the parent calls the site's own pool() once and reports how it went.
import { pool } from "../../src/server/db.ts";

process.on("message", async (message) => {
  if (message === "go") {
    try {
      const database = await pool();
      await database.query("SELECT count(*) FROM quotes");
      process.send({ ok: true });
    } catch (error) {
      process.send({ ok: false, code: error.code, error: error.message });
    }
  } else if (message === "stop") {
    await pool().then((database) => database.end(), () => {});
    process.disconnect();
  }
});
process.send({ started: true });
