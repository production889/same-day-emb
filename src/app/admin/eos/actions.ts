"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import {
  GOAL_DIRECTIONS,
  ISSUE_LISTS,
  MAX_BODY,
  MAX_TITLE,
  EOS_TOOLS,
  ROCK_STATUSES,
  TODO_DAYS,
  UNITS,
  VTO_KEYS,
  addDays,
  isIsoDate,
  isQuarter,
  possibleParents,
  readNumber,
  readRating,
  weekStart,
} from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { eosToolsFor, requireEosTool, requireOwner } from "@/server/auth";
import {
  addIssue,
  addMeasurable,
  addMeeting,
  addRock,
  addSeat,
  addTodo,
  archiveMeasurable,
  deleteIssue,
  deleteRock,
  deleteSeat,
  deleteTodo,
  getVto,
  leadershipPeople,
  listSeats,
  me,
  moveMeasurable,
  reopenIssue,
  saveIssue,
  saveMeasurable,
  saveRock,
  saveScore,
  saveSeat,
  saveTodo,
  saveVto,
  setRockStatus,
  setTodoDone,
  setIntegratorAccess,
  setTopRank,
  solveIssue,
  todoPeople,
  type Person,
} from "@/server/eos-db";

/** Every action here checks first that the person may use its EOS tool (the owner, or an Integrator given it), then refreshes the EOS pages. */

const EOS = "/admin/eos";
const done = () => revalidatePath(EOS, "layout");

const text = (formData: FormData, name: string) => (formData.get(name) ?? "").toString().trim();
const title = (formData: FormData) => text(formData, "title").replace(/\s+/g, " ").slice(0, MAX_TITLE);
const body = (formData: FormData, name: string) => text(formData, name).replace(/\r\n/g, "\n").slice(0, MAX_BODY);
const optionalBody = (formData: FormData, name: string) => body(formData, name) || null;
const id = (formData: FormData, name = "id") => {
  const parsed = z.uuid().safeParse(formData.get(name));
  return parsed.success ? parsed.data : null;
};

/** A person's key from the form, or null when it isn't one of these people (the leadership team unless given). */
async function who(formData: FormData, people: Promise<Person[]> = leadershipPeople()): Promise<string | null> {
  const key = text(formData, "who");
  return (await people).some((person) => person.key === key) ? key : null;
}

// ---------------------------------------------------------------------------
// Scorecard
// ---------------------------------------------------------------------------

async function readMeasurable(formData: FormData) {
  const name = title(formData);
  const person = await who(formData);
  const goal = readNumber(text(formData, "goal"));
  const direction = z.enum(GOAL_DIRECTIONS).safeParse(formData.get("direction"));
  const unit = z.enum(UNITS).safeParse(formData.get("unit"));
  if (name === "" || person === null || goal === null || goal === undefined || !direction.success || !unit.success) return null;
  return { title: name, who: person, goal, direction: direction.data, unit: unit.data };
}

export async function addMeasurableAction(formData: FormData): Promise<void> {
  await requireEosTool("scorecard");
  const measurable = await readMeasurable(formData);
  if (measurable) await addMeasurable(measurable);
  done();
}

export async function saveMeasurableAction(formData: FormData): Promise<void> {
  await requireEosTool("scorecard");
  const measurableId = id(formData);
  const measurable = await readMeasurable(formData);
  if (measurableId && measurable) await saveMeasurable({ id: measurableId, ...measurable });
  done();
}

export async function archiveMeasurableAction(formData: FormData): Promise<void> {
  await requireEosTool("scorecard");
  const measurableId = id(formData);
  if (measurableId) await archiveMeasurable(measurableId);
  done();
}

export async function moveMeasurableAction(formData: FormData): Promise<void> {
  await requireEosTool("scorecard");
  const measurableId = id(formData);
  const direction = z.enum(["up", "down"]).safeParse(formData.get("direction"));
  if (measurableId && direction.success) await moveMeasurable(measurableId, direction.data);
  done();
}

/** The whole grid in one save. Fields are named `score:<measurable id>:<Monday>`; an emptied cell clears the number. */
export async function saveScoresAction(formData: FormData): Promise<void> {
  await requireEosTool("scorecard");
  const { key } = await me();
  const latestWeek = weekStart(businessToday());
  for (const [name, value] of formData.entries()) {
    const match = /^score:([0-9a-f-]{36}):(\d{4}-\d{2}-\d{2})$/.exec(name);
    if (!match || typeof value !== "string") continue;
    const [, measurableId = "", week = ""] = match;
    if (!z.uuid().safeParse(measurableId).success || !isIsoDate(week) || weekStart(week) !== week || week > latestWeek) continue;
    const number = readNumber(value);
    if (number !== undefined) await saveScore(measurableId, week, number, key);
  }
  done();
}

// ---------------------------------------------------------------------------
// Rocks
// ---------------------------------------------------------------------------

export async function addRockAction(formData: FormData): Promise<void> {
  await requireEosTool("rocks");
  const name = title(formData);
  const person = await who(formData);
  const quarter = text(formData, "quarter");
  if (name !== "" && person !== null && isQuarter(quarter)) {
    await addRock({ title: name, details: optionalBody(formData, "details"), who: person, quarter, company: formData.get("company") === "on" });
  }
  done();
}

export async function saveRockAction(formData: FormData): Promise<void> {
  await requireEosTool("rocks");
  const rockId = id(formData);
  const name = title(formData);
  const person = await who(formData);
  const status = z.enum(ROCK_STATUSES).safeParse(formData.get("status"));
  if (rockId && name !== "" && person !== null && status.success) {
    await saveRock({ id: rockId, title: name, details: optionalBody(formData, "details"), who: person, company: formData.get("company") === "on", status: status.data });
  }
  done();
}

export async function rockStatusAction(formData: FormData): Promise<void> {
  await requireEosTool("rocks");
  const rockId = id(formData);
  const status = z.enum(ROCK_STATUSES).safeParse(formData.get("status"));
  if (rockId && status.success) await setRockStatus(rockId, status.data);
  done();
}

export async function deleteRockAction(formData: FormData): Promise<void> {
  await requireEosTool("rocks");
  const rockId = id(formData);
  if (rockId) await deleteRock(rockId);
  done();
}

// ---------------------------------------------------------------------------
// Issues
// ---------------------------------------------------------------------------

export async function addIssueAction(formData: FormData): Promise<void> {
  await requireEosTool("issues");
  const { key } = await me();
  const name = title(formData);
  const list = z.enum(ISSUE_LISTS).safeParse(formData.get("list"));
  if (name !== "") await addIssue({ title: name, details: optionalBody(formData, "details"), list: list.success ? list.data : "short-term", raisedBy: key });
  done();
}

export async function saveIssueAction(formData: FormData): Promise<void> {
  await requireEosTool("issues");
  const issueId = id(formData);
  const name = title(formData);
  const list = z.enum(ISSUE_LISTS).safeParse(formData.get("list"));
  if (issueId && name !== "" && list.success) await saveIssue({ id: issueId, title: name, details: optionalBody(formData, "details"), list: list.data });
  done();
}

export async function topRankAction(formData: FormData): Promise<void> {
  await requireEosTool("issues");
  const issueId = id(formData);
  const rank = z.enum(["1", "2", "3", "none"]).safeParse(formData.get("rank"));
  if (issueId && rank.success) await setTopRank(issueId, rank.data === "none" ? null : (Number(rank.data) as 1 | 2 | 3));
  done();
}

/** Solves an issue, with the to-do that came out of it if one was typed. */
export async function solveIssueAction(formData: FormData): Promise<void> {
  const user = await requireEosTool("issues");
  const issueId = id(formData);
  if (!issueId) return;
  const today = businessToday();
  const todo = text(formData, "todo").replace(/\s+/g, " ").slice(0, MAX_TITLE);
  const person = await who(formData, todoPeople());
  // The to-do is made only for someone who may use To-dos.
  if (todo !== "" && person !== null && (await eosToolsFor(user)).includes("todos")) await addTodo({ title: todo, who: person, due: addDays(today, TODO_DAYS), issueId });
  await solveIssue(issueId, optionalBody(formData, "solution"), today);
  done();
}

export async function reopenIssueAction(formData: FormData): Promise<void> {
  await requireEosTool("issues");
  const issueId = id(formData);
  if (issueId) await reopenIssue(issueId);
  done();
}

export async function deleteIssueAction(formData: FormData): Promise<void> {
  await requireEosTool("issues");
  const issueId = id(formData);
  if (issueId) await deleteIssue(issueId);
  done();
}

// ---------------------------------------------------------------------------
// To-dos
// ---------------------------------------------------------------------------

function dueDate(formData: FormData): string {
  const typed = text(formData, "due");
  return isIsoDate(typed) ? typed : addDays(businessToday(), TODO_DAYS);
}

export async function addTodoAction(formData: FormData): Promise<void> {
  await requireEosTool("todos");
  const name = title(formData);
  const person = await who(formData, todoPeople());
  if (name !== "" && person !== null) await addTodo({ title: name, who: person, due: dueDate(formData), issueId: null });
  done();
}

export async function saveTodoAction(formData: FormData): Promise<void> {
  await requireEosTool("todos");
  const todoId = id(formData);
  const name = title(formData);
  const person = await who(formData, todoPeople());
  if (todoId && name !== "" && person !== null) await saveTodo({ id: todoId, title: name, who: person, due: dueDate(formData) });
  done();
}

export async function todoDoneAction(formData: FormData): Promise<void> {
  await requireEosTool("todos");
  const todoId = id(formData);
  if (todoId) await setTodoDone(todoId, formData.get("done") === "yes" ? businessToday() : null);
  done();
}

export async function deleteTodoAction(formData: FormData): Promise<void> {
  await requireEosTool("todos");
  const todoId = id(formData);
  if (todoId) await deleteTodo(todoId);
  done();
}

// ---------------------------------------------------------------------------
// Level 10 meeting
// ---------------------------------------------------------------------------

/** Records a finished meeting: the day, headlines, and each person's 1-10 rating. */
export async function finishMeetingAction(formData: FormData): Promise<void> {
  await requireEosTool("l10");
  const { key } = await me();
  const ratings: Record<string, number> = {};
  for (const person of await leadershipPeople()) {
    const rating = readRating(text(formData, `rating:${person.key}`));
    if (rating !== null) ratings[person.key] = rating;
  }
  const typedDay = text(formData, "heldOn");
  await addMeeting({ heldOn: isIsoDate(typedDay) ? typedDay : businessToday(), headlines: optionalBody(formData, "headlines"), ratings, by: key });
  done();
}

// ---------------------------------------------------------------------------
// V/TO
// ---------------------------------------------------------------------------

export async function saveVtoAction(formData: FormData): Promise<void> {
  await requireEosTool("vto");
  const { key } = await me();
  const current = await getVto();
  for (const field of VTO_KEYS) {
    // Only what changed, so "last changed by" stays true for the rest.
    if (formData.has(field) && body(formData, field) !== (current[field]?.body ?? "")) await saveVto(field, body(formData, field), key);
  }
  done();
}

// ---------------------------------------------------------------------------
// Accountability Chart
// ---------------------------------------------------------------------------

async function readSeat(formData: FormData, seatId: string | null) {
  const name = title(formData);
  if (name === "") return null;
  const parent = id(formData, "parentId");
  const seats = await listSeats();
  const allowed = seatId === null ? seats : possibleParents(seats, seatId);
  return {
    title: name,
    person: text(formData, "person").replace(/\s+/g, " ").slice(0, MAX_TITLE),
    duties: body(formData, "duties"),
    parentId: parent !== null && allowed.some((seat) => seat.id === parent) ? parent : null,
  };
}

export async function addSeatAction(formData: FormData): Promise<void> {
  await requireEosTool("accountability");
  const seat = await readSeat(formData, null);
  if (seat) await addSeat(seat);
  done();
}

export async function saveSeatAction(formData: FormData): Promise<void> {
  await requireEosTool("accountability");
  const seatId = id(formData);
  const seat = seatId ? await readSeat(formData, seatId) : null;
  if (seatId && seat) await saveSeat({ id: seatId, ...seat });
  done();
}

export async function deleteSeatAction(formData: FormData): Promise<void> {
  await requireEosTool("accountability");
  const seatId = id(formData);
  if (seatId) await deleteSeat(seatId);
  done();
}

// ---------------------------------------------------------------------------
// Access (the owner only)
// ---------------------------------------------------------------------------

/** Saves which EOS tools one Integrator may open: the boxes ticked on the Access page. */
export async function setEosAccessAction(formData: FormData): Promise<void> {
  await requireOwner();
  const staffId = id(formData, "staffId");
  const tools = formData.getAll("tools").filter((value): value is (typeof EOS_TOOLS)[number] => (EOS_TOOLS as readonly unknown[]).includes(value));
  if (staffId) await setIntegratorAccess(staffId, tools);
  done();
}
