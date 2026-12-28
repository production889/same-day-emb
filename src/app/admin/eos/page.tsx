import type { Metadata } from "next";
import Link from "next/link";

import { TODO_DAYS, addDays, averageRating, isTodoLate, lastWeekOf, onGoal, quarterLabel, quarterOf, rockCompletion, shortDate, todoCompletion, type EosTool } from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { eosToolsFor, requireLeadership } from "@/server/auth";
import { listMeasurables, listMeetings, listOpenIssues, listRocks, listScores, listTodos, listTodosDue } from "@/server/eos-db";

import { EosFrame, cardClass } from "./eos-ui";

export const metadata: Metadata = { title: "The Big Picture" };
export const dynamic = "force-dynamic";

function Tile({ href, label, value, detail }: { href: string; label: string; value: string; detail: string }) {
  return (
    <Link href={href} className={`${cardClass} flex flex-col gap-1 p-5 hover:border-line-strong`}>
      <span className="text-sm text-slate">{label}</span>
      <span className="text-3xl font-semibold tabular-nums">{value}</span>
      <span className="text-sm text-slate">{detail}</span>
    </Link>
  );
}

/** Reads a tool's data only for someone who may open it. */
const when = <T,>(allowed: boolean, read: () => Promise<T>): Promise<T | null> => (allowed ? read() : Promise.resolve(null));

async function scorecardTile(today: string) {
  const lastWeek = lastWeekOf(today);
  const [measurables, scores] = await Promise.all([listMeasurables(), listScores([lastWeek])]);
  const entered = measurables.map((measurable) => onGoal(measurable, scores.get(`${measurable.id} ${lastWeek}`) ?? null));
  const missing = entered.filter((value) => value === null).length;
  return (
    <Tile
      href="/admin/eos/scorecard"
      label={`Scorecard, week of ${shortDate(lastWeek)}`}
      value={measurables.length === 0 ? "—" : `${entered.filter((value) => value === true).length} of ${measurables.length}`}
      detail={measurables.length === 0 ? "No numbers yet" : `on goal${missing > 0 ? ` · ${missing} not entered` : ""}`}
    />
  );
}

/** The week at a glance, with a way into each EOS tool this person may open. */
export default async function EosPage() {
  const user = await requireLeadership();
  const tools = await eosToolsFor(user);
  const can = (tool: EosTool) => tools.includes(tool);
  const today = businessToday();
  const quarter = quarterOf(today);
  const [scorecard, rocks, issues, todos, dueLastWeek, meetings] = await Promise.all([
    when(can("scorecard"), () => scorecardTile(today)),
    when(can("rocks"), () => listRocks(quarter)),
    when(can("issues"), () => listOpenIssues()),
    when(can("todos"), () => listTodos(today)),
    when(can("todos"), () => listTodosDue(addDays(today, -TODO_DAYS), today)),
    when(can("l10"), () => listMeetings(1)),
  ]);
  const rockRate = rocks ? rockCompletion(rocks.map((rock) => rock.status)) : null;
  const offTrack = rocks ? rocks.filter((rock) => rock.status === "off-track").length : 0;
  const open = todos ? todos.filter((todo) => todo.doneOn === null) : [];
  const mine = open.filter((todo) => todo.who === (user.staffId ?? "owner"));
  const late = open.filter((todo) => isTodoLate(todo, today)).length;
  const todoRate = dueLastWeek ? todoCompletion(dueLastWeek, today) : null;
  const meeting = meetings?.[0];
  const rating = meeting ? averageRating(Object.values(meeting.ratings)) : null;

  return (
    <EosFrame tab="home" title="The Big Picture" intro={`Hi ${user.name}. Your tools for running the shop.`}>
      <Link href="/admin/eos/guide" className={`${cardClass} flex flex-wrap items-center justify-between gap-3 border-lime/60 p-5 hover:border-lime`}>
        <span>
          <span className="block font-semibold">New here? Start here.</span>
          <span className="block text-sm text-slate">What each tool is, why it matters, how to use it, and how a week runs.</span>
        </span>
        <span className="text-sm font-semibold text-lime">Open the guide →</span>
      </Link>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {todos ? (
          <Tile
            href="/admin/eos/todos"
            label="To-dos"
            value={String(open.length)}
            detail={`open · ${mine.length} yours${late > 0 ? ` · ${late} late` : ""}${todoRate?.percent == null ? "" : ` · ${todoRate.percent}% done last 7 days`}`}
          />
        ) : null}
        {scorecard}
        {rockRate ? (
          <Tile
            href="/admin/eos/rocks"
            label={`Rocks, ${quarterLabel(quarter)}`}
            value={rockRate.total === 0 ? "—" : `${rockRate.done} of ${rockRate.total}`}
            detail={rockRate.total === 0 ? "No Rocks set for this quarter" : `done${offTrack > 0 ? ` · ${offTrack} off track` : ""}`}
          />
        ) : null}
        {issues ? <Tile href="/admin/eos/issues" label="Issues" value={String(issues.length)} detail={`open · ${issues.filter((issue) => issue.topRank !== null).length} in the top three`} /> : null}
        {meetings ? <Tile href="/admin/eos/l10" label="Level 10 meeting" value={rating === null ? "—" : String(rating)} detail={meeting ? `average rating, ${shortDate(meeting.heldOn)}` : "No meetings recorded yet"} /> : null}
        {can("vto") ? <Tile href="/admin/eos/vto" label="Vision" value="V/TO" detail="Core values, focus, targets and plans" /> : null}
        {can("accountability") ? <Tile href="/admin/eos/accountability" label="Who does what" value="Seats" detail="The Accountability Chart" /> : null}
      </div>
    </EosFrame>
  );
}
