import "server-only";

import { randomUUID } from "node:crypto";

import { OWNER_KEY } from "@/domain/mentions";
import { readTools, type EosTool, type GoalDirection, type IssueList, type Measurable, type Quarter, type RockStatus, type Seat, type Unit, type VtoKey } from "@/domain/eos";

import { eosToolsFor, requireEosTool, requireLeadership, requireOwner, type CurrentUser } from "./auth";
import { pool } from "./db";
import { eosToolsForStaff } from "./eos-access-db";
import { personKey } from "./team-notes";

/**
 * EOS tools for the leadership team: the owner and the Integrator. Every exported function checks who is
 * asking itself: requireEosTool for the tool it belongs to, so an Integrator reaches only the tools the owner
 * gave them, even from another page.
 */

export interface Person {
  /** Staff id, or "owner". */
  key: string;
  name: string;
}

/** Who can own a Rock or a number: the owner, and everyone with an Integrator login that is on. */
export async function leadershipPeople(): Promise<Person[]> {
  await requireLeadership();
  const rows = (await (await pool()).query<Person>("SELECT id::text AS key, name FROM staff WHERE active AND role = 'integrator' ORDER BY lower(name)")).rows;
  return [{ key: OWNER_KEY, name: "Owner" }, ...rows];
}

/** Who can own a to-do: the owner, and everyone on the team whose login is on, whatever their role. */
export async function todoPeople(): Promise<Person[]> {
  await requireLeadership();
  const rows = (await (await pool()).query<Person>("SELECT id::text AS key, name FROM staff WHERE active ORDER BY lower(name)")).rows;
  return [{ key: OWNER_KEY, name: "Owner" }, ...rows];
}

/** The signed-in person's key, for "raised by" and "updated by". */
export async function me(): Promise<{ user: CurrentUser; key: string }> {
  const user = await requireLeadership();
  return { user, key: personKey(user) };
}

// ---------------------------------------------------------------------------
// Scorecard
// ---------------------------------------------------------------------------

export async function listMeasurables(): Promise<Measurable[]> {
  await requireEosTool("scorecard");
  const rows = (
    await (await pool()).query<{ id: string; title: string; who: string; goal: string; direction: GoalDirection; unit: Unit }>(
      "SELECT id::text, title, who, goal::text, direction, unit FROM eos_measurables WHERE NOT archived ORDER BY position, created_at",
    )
  ).rows;
  return rows.map((row) => ({ ...row, goal: Number(row.goal) }));
}

/** Numbers for these weeks, keyed `${measurableId} ${week}`. */
export async function listScores(weeks: string[]): Promise<Map<string, number>> {
  await requireEosTool("scorecard");
  const rows = (await (await pool()).query<{ key: string; value: string }>("SELECT measurable_id::text || ' ' || week::text AS key, value::text FROM eos_scores WHERE week = ANY($1::date[])", [weeks])).rows;
  return new Map(rows.map((row) => [row.key, Number(row.value)]));
}

export async function addMeasurable(measurable: Omit<Measurable, "id">): Promise<void> {
  await requireEosTool("scorecard");
  await (await pool()).query(
    `INSERT INTO eos_measurables (id, title, who, goal, direction, unit, position)
     VALUES ($1, $2, $3, $4, $5, $6, (SELECT coalesce(max(position), 0) + 1 FROM eos_measurables))`,
    [randomUUID(), measurable.title, measurable.who, measurable.goal, measurable.direction, measurable.unit],
  );
}

export async function saveMeasurable(measurable: Measurable): Promise<void> {
  await requireEosTool("scorecard");
  await (await pool()).query("UPDATE eos_measurables SET title = $2, who = $3, goal = $4, direction = $5, unit = $6 WHERE id = $1", [
    measurable.id,
    measurable.title,
    measurable.who,
    measurable.goal,
    measurable.direction,
    measurable.unit,
  ]);
}

/** Takes a number off the Scorecard. Its past weeks are kept. */
export async function archiveMeasurable(id: string): Promise<void> {
  await requireEosTool("scorecard");
  await (await pool()).query("UPDATE eos_measurables SET archived = true WHERE id = $1", [id]);
}

/** Swaps a number with the one above or below it. */
export async function moveMeasurable(id: string, direction: "up" | "down"): Promise<void> {
  await requireEosTool("scorecard");
  const list = await listMeasurables();
  const index = list.findIndex((measurable) => measurable.id === id);
  const other = list[direction === "up" ? index - 1 : index + 1];
  if (index === -1 || other === undefined) return;
  const order = list.map((measurable) => measurable.id);
  [order[index], order[list.indexOf(other)]] = [other.id, id];
  await (await pool()).query("UPDATE eos_measurables m SET position = o.position FROM unnest($1::uuid[]) WITH ORDINALITY AS o (id, position) WHERE m.id = o.id", [order]);
}

/** Saves a week's number, or clears it when value is null. */
export async function saveScore(measurableId: string, week: string, value: number | null, by: string): Promise<void> {
  await requireEosTool("scorecard");
  const database = await pool();
  if (value === null) {
    await database.query("DELETE FROM eos_scores WHERE measurable_id = $1 AND week = $2", [measurableId, week]);
    return;
  }
  await database.query(
    `INSERT INTO eos_scores (measurable_id, week, value, updated_by) SELECT id, $2, $3, $4 FROM eos_measurables WHERE id = $1
     ON CONFLICT (measurable_id, week) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [measurableId, week, value, by],
  );
}

// ---------------------------------------------------------------------------
// Rocks
// ---------------------------------------------------------------------------

export interface Rock {
  id: string;
  title: string;
  details: string | null;
  who: string;
  quarter: Quarter;
  company: boolean;
  status: RockStatus;
}

export async function listRocks(quarter: Quarter): Promise<Rock[]> {
  await requireEosTool("rocks");
  return (await (await pool()).query<Rock>("SELECT id::text, title, details, who, quarter, company, status FROM eos_rocks WHERE quarter = $1 ORDER BY company DESC, created_at", [quarter])).rows;
}

export async function addRock(rock: Omit<Rock, "id" | "status">): Promise<void> {
  await requireEosTool("rocks");
  await (await pool()).query("INSERT INTO eos_rocks (id, title, details, who, quarter, company) VALUES ($1, $2, $3, $4, $5, $6)", [
    randomUUID(),
    rock.title,
    rock.details,
    rock.who,
    rock.quarter,
    rock.company,
  ]);
}

export async function saveRock(rock: Omit<Rock, "quarter">): Promise<void> {
  await requireEosTool("rocks");
  await (await pool()).query("UPDATE eos_rocks SET title = $2, details = $3, who = $4, company = $5, status = $6 WHERE id = $1", [rock.id, rock.title, rock.details, rock.who, rock.company, rock.status]);
}

export async function setRockStatus(id: string, status: RockStatus): Promise<void> {
  await requireEosTool("rocks");
  await (await pool()).query("UPDATE eos_rocks SET status = $2 WHERE id = $1", [id, status]);
}

export async function deleteRock(id: string): Promise<void> {
  await requireEosTool("rocks");
  await (await pool()).query("DELETE FROM eos_rocks WHERE id = $1", [id]);
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

export interface Issue {
  id: string;
  title: string;
  details: string | null;
  raisedBy: string;
  list: IssueList;
  topRank: number | null;
  solvedOn: string | null;
  solution: string | null;
  createdAt: string;
}

const ISSUE_SELECT = "SELECT id::text, title, details, raised_by AS \"raisedBy\", list, top_rank AS \"topRank\", solved_on::text AS \"solvedOn\", solution, created_at::text AS \"createdAt\" FROM eos_issues";

/** Open issues, the top three first, then oldest first. */
export async function listOpenIssues(): Promise<Issue[]> {
  await requireEosTool("issues");
  return (await (await pool()).query<Issue>(`${ISSUE_SELECT} WHERE solved_on IS NULL ORDER BY top_rank NULLS LAST, created_at`)).rows;
}

export async function listSolvedIssues(limit: number): Promise<Issue[]> {
  await requireEosTool("issues");
  return (await (await pool()).query<Issue>(`${ISSUE_SELECT} WHERE solved_on IS NOT NULL ORDER BY solved_on DESC, created_at DESC LIMIT $1`, [limit])).rows;
}

export async function addIssue(issue: { title: string; details: string | null; list: IssueList; raisedBy: string }): Promise<void> {
  await requireEosTool("issues");
  await (await pool()).query("INSERT INTO eos_issues (id, title, details, list, raised_by) VALUES ($1, $2, $3, $4, $5)", [randomUUID(), issue.title, issue.details, issue.list, issue.raisedBy]);
}

export async function saveIssue(issue: { id: string; title: string; details: string | null; list: IssueList }): Promise<void> {
  await requireEosTool("issues");
  // An issue moved to the long-term list leaves this week's top three.
  await (await pool()).query("UPDATE eos_issues SET title = $2, details = $3, list = $4, top_rank = CASE WHEN $4 = 'long-term' THEN NULL ELSE top_rank END WHERE id = $1", [
    issue.id,
    issue.title,
    issue.details,
    issue.list,
  ]);
}

/** Puts an issue in this week's top three at a rank, taking the rank from whichever issue held it; null takes it out. */
export async function setTopRank(id: string, rank: 1 | 2 | 3 | null): Promise<void> {
  await requireEosTool("issues");
  const client = await (await pool()).connect();
  try {
    await client.query("BEGIN");
    if (rank !== null) await client.query("UPDATE eos_issues SET top_rank = NULL WHERE top_rank = $1 AND solved_on IS NULL", [rank]);
    await client.query("UPDATE eos_issues SET top_rank = $2, list = CASE WHEN $2::smallint IS NULL THEN list ELSE 'short-term' END WHERE id = $1 AND solved_on IS NULL", [id, rank]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function solveIssue(id: string, solution: string | null, today: string): Promise<void> {
  await requireEosTool("issues");
  await (await pool()).query("UPDATE eos_issues SET solved_on = $2, solution = $3, top_rank = NULL WHERE id = $1", [id, today, solution]);
}

export async function reopenIssue(id: string): Promise<void> {
  await requireEosTool("issues");
  await (await pool()).query("UPDATE eos_issues SET solved_on = NULL WHERE id = $1", [id]);
}

export async function deleteIssue(id: string): Promise<void> {
  await requireEosTool("issues");
  await (await pool()).query("DELETE FROM eos_issues WHERE id = $1", [id]);
}

// ---------------------------------------------------------------------------
// To-dos
// ---------------------------------------------------------------------------

export interface Todo {
  id: string;
  title: string;
  who: string;
  due: string;
  doneOn: string | null;
  issueTitle: string | null;
}

const TODO_SELECT = `SELECT t.id::text, t.title, t.who, t.due::text, t.done_on::text AS "doneOn", i.title AS "issueTitle"
  FROM eos_todos t LEFT JOIN eos_issues i ON i.id = t.issue_id`;

/** The issue a to-do came from is shown only to someone who may open the Issues list. */
async function withIssues(user: CurrentUser, todos: Todo[]): Promise<Todo[]> {
  return (await eosToolsFor(user)).includes("issues") ? todos : todos.map((todo) => ({ ...todo, issueTitle: null }));
}

/** Open to-dos, and those done on or after `doneSince`. */
export async function listTodos(doneSince: string): Promise<Todo[]> {
  const user = await requireEosTool("todos");
  return withIssues(user, (await (await pool()).query<Todo>(`${TODO_SELECT} WHERE t.done_on IS NULL OR t.done_on >= $1 ORDER BY t.done_on IS NOT NULL, t.due, t.created_at`, [doneSince])).rows);
}

/** To-dos due between two days, done or not, for the completion rate. */
export async function listTodosDue(from: string, to: string): Promise<Todo[]> {
  const user = await requireEosTool("todos");
  return withIssues(user, (await (await pool()).query<Todo>(`${TODO_SELECT} WHERE t.due BETWEEN $1 AND $2`, [from, to])).rows);
}

export async function addTodo(todo: { title: string; who: string; due: string; issueId: string | null }): Promise<void> {
  await requireEosTool("todos");
  await (await pool()).query("INSERT INTO eos_todos (id, title, who, due, issue_id) VALUES ($1, $2, $3, $4, $5)", [randomUUID(), todo.title, todo.who, todo.due, todo.issueId]);
}

export async function saveTodo(todo: { id: string; title: string; who: string; due: string }): Promise<void> {
  await requireEosTool("todos");
  await (await pool()).query("UPDATE eos_todos SET title = $2, who = $3, due = $4 WHERE id = $1", [todo.id, todo.title, todo.who, todo.due]);
}

export async function setTodoDone(id: string, doneOn: string | null): Promise<void> {
  await requireEosTool("todos");
  await (await pool()).query("UPDATE eos_todos SET done_on = $2 WHERE id = $1", [id, doneOn]);
}

export async function deleteTodo(id: string): Promise<void> {
  await requireEosTool("todos");
  await (await pool()).query("DELETE FROM eos_todos WHERE id = $1", [id]);
}

// ---------------------------------------------------------------------------
// Level 10 meetings
// ---------------------------------------------------------------------------

export interface Meeting {
  id: string;
  heldOn: string;
  headlines: string | null;
  ratings: Record<string, number>;
}

export async function listMeetings(limit: number): Promise<Meeting[]> {
  await requireEosTool("l10");
  return (await (await pool()).query<Meeting>('SELECT id::text, held_on::text AS "heldOn", headlines, ratings FROM eos_meetings ORDER BY held_on DESC, created_at DESC LIMIT $1', [limit])).rows;
}

export async function addMeeting(meeting: { heldOn: string; headlines: string | null; ratings: Record<string, number>; by: string }): Promise<void> {
  await requireEosTool("l10");
  await (await pool()).query("INSERT INTO eos_meetings (id, held_on, headlines, ratings, created_by) VALUES ($1, $2, $3, $4, $5)", [
    randomUUID(),
    meeting.heldOn,
    meeting.headlines,
    JSON.stringify(meeting.ratings),
    meeting.by,
  ]);
}

// ---------------------------------------------------------------------------
// V/TO
// ---------------------------------------------------------------------------

export async function getVto(): Promise<Partial<Record<VtoKey, { body: string; updatedAt: string; updatedBy: string }>>> {
  await requireEosTool("vto");
  const rows = (await (await pool()).query<{ key: VtoKey; body: string; updated_at: Date; updated_by: string }>("SELECT key, body, updated_at, updated_by FROM eos_vto")).rows;
  return Object.fromEntries(rows.map((row) => [row.key, { body: row.body, updatedAt: row.updated_at.toISOString(), updatedBy: row.updated_by }]));
}

export async function saveVto(key: VtoKey, body: string, by: string): Promise<void> {
  await requireEosTool("vto");
  await (await pool()).query(
    `INSERT INTO eos_vto (key, body, updated_by) VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE SET body = EXCLUDED.body, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, body, by],
  );
}

// ---------------------------------------------------------------------------
// Accountability Chart
// ---------------------------------------------------------------------------

export async function listSeats(): Promise<Seat[]> {
  await requireEosTool("accountability");
  return (await (await pool()).query<Seat>('SELECT id::text, title, person, duties, parent_id::text AS "parentId", position FROM eos_seats ORDER BY position, title')).rows;
}

export async function addSeat(seat: { title: string; person: string; duties: string; parentId: string | null }): Promise<void> {
  await requireEosTool("accountability");
  await (await pool()).query(
    "INSERT INTO eos_seats (id, title, person, duties, parent_id, position) VALUES ($1, $2, $3, $4, $5, (SELECT coalesce(max(position), 0) + 1 FROM eos_seats))",
    [randomUUID(), seat.title, seat.person, seat.duties, seat.parentId],
  );
}

export async function saveSeat(seat: { id: string; title: string; person: string; duties: string; parentId: string | null }): Promise<void> {
  await requireEosTool("accountability");
  await (await pool()).query("UPDATE eos_seats SET title = $2, person = $3, duties = $4, parent_id = $5 WHERE id = $1", [seat.id, seat.title, seat.person, seat.duties, seat.parentId]);
}

/** Deletes a seat. The seats under it move up to report to the seat it reported to. */
export async function deleteSeat(id: string): Promise<void> {
  await requireEosTool("accountability");
  const database = await pool();
  await database.query("UPDATE eos_seats SET parent_id = (SELECT parent_id FROM eos_seats WHERE id = $1) WHERE parent_id = $1", [id]);
  await database.query("DELETE FROM eos_seats WHERE id = $1", [id]);
}

// ---------------------------------------------------------------------------
// Access (the owner only)
// ---------------------------------------------------------------------------

export interface IntegratorAccess {
  staffId: string;
  name: string;
  tools: EosTool[];
}

/** Every Integrator whose login is on, and the EOS tools they may open. */
export async function listIntegratorAccess(): Promise<IntegratorAccess[]> {
  await requireOwner();
  const rows = (
    await (await pool()).query<{ id: string; name: string }>("SELECT id::text, name FROM staff WHERE active AND role = 'integrator' ORDER BY lower(name)")
  ).rows;
  return Promise.all(rows.map(async (row) => ({ staffId: row.id, name: row.name, tools: await eosToolsForStaff(row.id) })));
}

/** Sets which EOS tools an Integrator may open. Only for someone who is an Integrator. */
export async function setIntegratorAccess(staffId: string, tools: EosTool[]): Promise<void> {
  await requireOwner();
  await (await pool()).query(
    `INSERT INTO eos_access (staff_id, tools) SELECT id, $2 FROM staff WHERE id = $1 AND role = 'integrator'
     ON CONFLICT (staff_id) DO UPDATE SET tools = EXCLUDED.tools, updated_at = now()`,
    [staffId, readTools(tools)],
  );
}
