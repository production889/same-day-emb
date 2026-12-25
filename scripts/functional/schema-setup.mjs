// Part of npm run test:functional: several server instances run the database setup in src/server/db.ts at the
// same moment. Each instance is its own process running the real pool(). They work in a schema of their own
// inside the local test database, which is removed afterwards.
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import pg from "pg";

const WORKER = fileURLToPath(new URL("./schema-setup-worker.mjs", import.meta.url));
const INSTANCES = 4;
const TIMEOUT_MS = 20_000;

function nextMessage(worker) {
  return new Promise((resolve, reject) => {
    const settle = (action, value) => {
      clearTimeout(timer);
      worker.off("message", onMessage);
      worker.off("exit", onExit);
      action(value);
    };
    const onMessage = (message) => settle(resolve, message);
    const onExit = (code) => settle(reject, new Error(`a setup worker stopped early (exit ${code})`));
    const timer = setTimeout(() => settle(reject, new Error("a setup worker did not answer in time")), TIMEOUT_MS);
    worker.on("message", onMessage);
    worker.on("exit", onExit);
  });
}

export async function runSchemaSetupChecks({ databaseUrl, check }) {
  const name = `setup_test_${randomUUID().replace(/-/g, "")}`;
  const url = new URL(databaseUrl);
  url.searchParams.set("options", `-c search_path=${name}`);
  url.searchParams.set("application_name", name);

  const admin = new pg.Client({ connectionString: databaseUrl });
  // Stands in for a customer request that is reading quotes while instances start.
  const reader = new pg.Client({ connectionString: databaseUrl });
  const workers = [];

  const start = async (count) => {
    const started = Array.from({ length: count }, () =>
      fork(WORKER, {
        execArgv: ["--conditions=react-server", "--experimental-strip-types", "--no-warnings"],
        env: { PATH: process.env.PATH ?? "", DATABASE_URL: url.href },
      }),
    );
    workers.push(...started);
    await Promise.all(started.map(nextMessage));
    return started;
  };
  const go = (list) =>
    Promise.all(
      list.map((worker) => {
        const answer = nextMessage(worker);
        worker.send("go");
        return answer;
      }),
    );
  const waiting = async (count) => {
    for (const end = Date.now() + TIMEOUT_MS; Date.now() < end; await new Promise((resolve) => setTimeout(resolve, 20))) {
      const { rows } = await admin.query("SELECT pid FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [name]);
      if (rows.length >= count) return rows;
    }
    throw new Error(`${count} setups never got as far as waiting for a lock`);
  };
  const describe = (results) => JSON.stringify(results.filter((result) => !result.ok));

  try {
    await Promise.all([admin.connect(), reader.connect()]);
    await admin.query(`CREATE SCHEMA ${name}`);

    const empty = await go(await start(INSTANCES));
    check("instances starting together can set up an empty database", empty.every((result) => result.ok), describe(empty));
    // The rest needs the tables, whatever happened above.
    if (!empty.some((result) => result.ok)) return;

    // The reader holds every setup at its first ALTER TABLE, so they are all in progress at once. Without
    // the setup lock they each hold a share lock on quotes by then, and Postgres reports a deadlock.
    const together = await start(INSTANCES);
    await reader.query("BEGIN");
    await reader.query(`SELECT count(*) FROM ${name}.quotes`);
    const answers = go(together);
    answers.catch(() => {});
    await waiting(INSTANCES);
    await reader.query("COMMIT");
    const results = await answers;
    check("instances starting together do not deadlock", results.every((result) => result.ok), describe(results));

    // One instance whose first setup is cut off, then a second request to the same instance.
    const [instance] = await start(1);
    await reader.query("BEGIN");
    await reader.query(`SELECT count(*) FROM ${name}.quotes`);
    const failing = go([instance]);
    failing.catch(() => {});
    const [{ pid }] = await waiting(1);
    await admin.query("SELECT pg_cancel_backend($1)", [pid]);
    const [failed] = await failing;
    await reader.query("COMMIT");
    check("a setup that fails is reported to the request that needed it", failed.ok === false && failed.code === "57014", JSON.stringify(failed));
    const [retried] = await go([instance]);
    check("the next request to that instance runs the setup again", retried.ok, JSON.stringify(retried));

    const held = await admin.query(
      "SELECT 1 FROM pg_locks l JOIN pg_stat_activity a USING (pid) WHERE l.locktype = 'advisory' AND a.application_name = $1",
      [name],
    );
    check("no setup lock is left behind, though connections stay open", held.rowCount === 0);
  } finally {
    await Promise.all(
      workers.map(async (worker) => {
        if (worker.exitCode !== null || !worker.connected) return;
        const exited = new Promise((resolve) => worker.once("exit", resolve));
        const timer = setTimeout(() => worker.kill("SIGKILL"), 5_000);
        worker.send("stop");
        await exited;
        clearTimeout(timer);
      }),
    );
    await reader.end().catch(() => {});
    await admin.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`).catch(() => {});
    await admin.end().catch(() => {});
  }
}
