import type { Metadata } from "next";
import Link from "next/link";

import { addDays, averageRating, isTodoLate, lastWeekOf, onGoal, quarterLabel, quarterOf, rockCompletion, shortDate, todoCompletion } from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { requireLeadership } from "@/server/auth";
import { listMeasurables, listMeetings, listOpenIssues, listRocks, listScores, listTodos, listTodosDue } from "@/server/eos-db";

import { EosFrame, cardClass } from "./eos-ui";

export const metadata: Metadata = { title: "EOS" };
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

/** The leadership team's week at a glance, with a way into each EOS tool. */
export default async function EosPage() {
  const user = await requireLeadership();
  const today = businessToday();
  const quarter = quarterOf(today);
  const lastWeek = lastWeekOf(today);
  const [measurables, rocks, issues, todos, dueLastWeek, meetings] = await Promise.all([
    listMeasurables(),
    listRocks(quarter),
    listOpenIssues(),
    listTodos(today),
    listTodosDue(addDays(today, -7), today),
    listMeetings(1),
  ]);
  const scores = await listScores([lastWeek]);
  const entered = measurables.map((measurable) => onGoal(measurable, scores.get(`${measurable.id} ${lastWeek}`) ?? null));
  const onCount = entered.filter((value) => value === true).length;
  const missing = entered.filter((value) => value === null).length;
  const rockRate = rockCompletion(rocks.map((rock) => rock.status));
  const offTrack = rocks.filter((rock) => rock.status === "off-track").length;
  const open = todos.filter((todo) => todo.doneOn === null);
  const late = open.filter((todo) => isTodoLate(todo, today)).length;
  const todoRate = todoCompletion(dueLastWeek, today);
  const meeting = meetings[0];
  const rating = meeting ? averageRating(Object.values(meeting.ratings)) : null;

  return (
    <EosFrame tab="home" title="EOS" intro={`Hi ${user.name}. The Scorecard, Rocks, Issues and To-dos for the leadership team, and the weekly Level 10 meeting.`}>
      <Link href="/admin/eos/guide" className={`${cardClass} flex flex-wrap items-center justify-between gap-3 border-lime/60 p-5 hover:border-lime`}>
        <span>
          <span className="block font-semibold">New to EOS? Start here.</span>
          <span className="block text-sm text-slate">What each tool is, why it matters, how to use it, and how a week runs.</span>
        </span>
        <span className="text-sm font-semibold text-lime">Open the guide →</span>
      </Link>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Tile
          href="/admin/eos/scorecard"
          label={`Scorecard, week of ${shortDate(lastWeek)}`}
          value={measurables.length === 0 ? "—" : `${onCount} of ${measurables.length}`}
          detail={measurables.length === 0 ? "No numbers yet" : `on goal${missing > 0 ? ` · ${missing} not entered` : ""}`}
        />
        <Tile
          href="/admin/eos/rocks"
          label={`Rocks, ${quarterLabel(quarter)}`}
          value={rockRate.total === 0 ? "—" : `${rockRate.done} of ${rockRate.total}`}
          detail={rockRate.total === 0 ? "No Rocks set for this quarter" : `done${offTrack > 0 ? ` · ${offTrack} off track` : ""}`}
        />
        <Tile href="/admin/eos/todos" label="To-dos" value={String(open.length)} detail={`open${late > 0 ? ` · ${late} late` : ""}${todoRate.percent === null ? "" : ` · ${todoRate.percent}% done last 7 days`}`} />
        <Tile href="/admin/eos/issues" label="Issues" value={String(issues.length)} detail={`open · ${issues.filter((issue) => issue.topRank !== null).length} in the top three`} />
        <Tile href="/admin/eos/l10" label="Level 10 meeting" value={rating === null ? "—" : String(rating)} detail={meeting ? `average rating, ${shortDate(meeting.heldOn)}` : "No meetings recorded yet"} />
        <Tile href="/admin/eos/vto" label="Vision" value="V/TO" detail="Core values, focus, targets and plans · Accountability Chart" />
      </div>
    </EosFrame>
  );
}
