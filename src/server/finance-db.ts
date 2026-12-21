import "server-only";

import { doneKey } from "@/domain/finance-calendar";

import { pool } from "./db";

/** doneKey(key, period) for every finance to-do item marked done. */
export async function listFinanceTasksDone(): Promise<Set<string>> {
  const result = await (await pool()).query<{ task_key: string; period: string }>(
    "SELECT task_key, period FROM finance_task_done WHERE done_at >= now() - interval '2 years'",
  );
  return new Set(result.rows.map((row) => doneKey(row.task_key, row.period)));
}

export async function setFinanceTaskDone(key: string, period: string, done: boolean, by: string): Promise<void> {
  const database = await pool();
  if (done) {
    await database.query(
      "INSERT INTO finance_task_done (task_key, period, done_by) VALUES ($1, $2, $3) ON CONFLICT (task_key, period) DO NOTHING",
      [key, period, by],
    );
  } else {
    await database.query("DELETE FROM finance_task_done WHERE task_key = $1 AND period = $2", [key, period]);
  }
}
