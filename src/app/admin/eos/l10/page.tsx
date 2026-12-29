import type { Metadata } from "next";
import Link from "next/link";

import { L10_AGENDA, ROCK_LABELS, ROCK_STATUSES, TODO_DAYS, addDays, averageRating, formatValue, goalText, lastWeekOf, onGoal, quarterLabel, quarterOf, shortDate, todoCompletion, type EosTool } from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { eosToolsFor, requireEosTool } from "@/server/auth";
import { leadershipPeople, listMeasurables, listMeetings, listOpenIssues, listRocks, listScores, listTodos, listTodosDue, todoPeople } from "@/server/eos-db";

import { Pill } from "../../production-ui";
import { finishMeetingAction, rockStatusAction, solveIssueAction } from "../actions";
import { EosFrame, Empty, PersonSelect, areaClass, cardClass, fieldClass, labelClass, nameOf, primaryButton, smallButton } from "../eos-ui";
import { AddTodoForm, TodoRow } from "../todo-ui";
import { AgendaTimer } from "./agenda-timer";

export const metadata: Metadata = { title: "Level 10 meeting" };
export const dynamic = "force-dynamic";

const part = (key: (typeof L10_AGENDA)[number]["key"]) => L10_AGENDA.find((item) => item.key === key)!;

function Part({ id, children }: { id: (typeof L10_AGENDA)[number]["key"]; children?: React.ReactNode }) {
  const item = part(id);
  return (
    <section id={id} className={`${cardClass} scroll-mt-20 p-5`}>
      <h2 className="flex items-baseline justify-between gap-3 font-semibold">
        {L10_AGENDA.indexOf(item) + 1}. {item.label}
        <span className="text-sm font-normal text-slate">{item.minutes} min</span>
      </h2>
      <p className="mt-1 text-sm text-slate">{item.help}</p>
      {children ? <div className="mt-4">{children}</div> : null}
    </section>
  );
}

/** In place of a part whose tool the owner hasn't shared with this person. */
function NotShared() {
  return <p className="text-sm text-slate">Not shared with you. The owner chooses who sees this.</p>;
}

/** The weekly leadership meeting, in the EOS order, with everything it needs on one page. */
export default async function LevelTenPage() {
  const user = await requireEosTool("l10");
  const tools = await eosToolsFor(user);
  const can = (tool: EosTool) => tools.includes(tool);
  const when = <T,>(tool: EosTool, read: () => Promise<T[]>): Promise<T[]> => (can(tool) ? read() : Promise.resolve([]));
  const today = businessToday();
  const quarter = quarterOf(today);
  const lastWeek = lastWeekOf(today);
  const [people, todoOwners, measurables, scores, rocks, issues, todos, dueLastWeek, meetings] = await Promise.all([
    leadershipPeople(),
    can("todos") ? todoPeople() : Promise.resolve([]),
    when("scorecard", () => listMeasurables()),
    can("scorecard") ? listScores([lastWeek]) : Promise.resolve(new Map<string, number>()),
    when("rocks", () => listRocks(quarter)),
    when("issues", () => listOpenIssues()),
    when("todos", () => listTodos(addDays(today, -TODO_DAYS))),
    when("todos", () => listTodosDue(addDays(today, -TODO_DAYS), today)),
    listMeetings(8),
  ]);
  const top = issues.filter((issue) => issue.topRank !== null);
  const shortTerm = issues.filter((issue) => issue.list === "short-term" && issue.topRank === null);
  const rate = todoCompletion(dueLastWeek, today);
  // The to-dos to review: open ones, and those done since the last meeting.
  const reviewTodos = todos.filter((todo) => todo.doneOn === null || todo.doneOn >= (meetings[0]?.heldOn ?? addDays(today, -TODO_DAYS)));

  return (
    <EosFrame tab="l10" title="Level 10 meeting" intro="Same day, same time, every week, 90 minutes. Start on time, end on time.">
      <section className={`${cardClass} p-5`}>
        <AgendaTimer />
      </section>

      <Part id="segue" />

      <Part id="scorecard">
        {can("scorecard") ? (
          <>
        {measurables.length === 0 ? (
          <p className="text-sm text-slate">
            No numbers yet. <Link href="/admin/eos/scorecard" className="underline">Set up the Scorecard.</Link>
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {measurables.map((measurable) => {
              const value = scores.get(`${measurable.id} ${lastWeek}`) ?? null;
              const result = onGoal(measurable, value);
              return (
                <li key={measurable.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                  <span className="font-medium">{measurable.title}</span>
                  <span className="text-slate">{nameOf(people, measurable.who)}</span>
                  <span className="text-slate">Goal {goalText(measurable)}</span>
                  {result === null ? <Pill tone="notice">Not entered</Pill> : <Pill tone={result ? "good" : "danger"}>{formatValue(value!, measurable.unit)}</Pill>}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-3 text-sm text-slate">
          Week of {shortDate(lastWeek)}. <Link href="/admin/eos/scorecard" className="underline">Enter numbers</Link>
        </p>
          </>
        ) : (
          <NotShared />
        )}
      </Part>

      <Part id="rocks">
        {can("rocks") ? (
          <>
        {rocks.length === 0 ? (
          <p className="text-sm text-slate">No Rocks for {quarterLabel(quarter)}.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {rocks.map((rock) => (
              <li key={rock.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 font-medium">{rock.title}</span>
                <span className="text-slate">{rock.company ? "Company" : nameOf(people, rock.who)}</span>
                <form action={rockStatusAction} className="flex gap-1">
                  <input type="hidden" name="id" value={rock.id} />
                  {ROCK_STATUSES.slice(0, 2).map((status) => (
                    <button key={status} type="submit" name="status" value={status} aria-pressed={rock.status === status} className={`${smallButton} ${rock.status === status ? (status === "on-track" ? "border-lime text-lime" : "border-danger text-danger") : ""}`}>
                      {ROCK_LABELS[status]}
                    </button>
                  ))}
                </form>
              </li>
            ))}
          </ul>
        )}
          </>
        ) : (
          <NotShared />
        )}
      </Part>

      <Part id="headlines">
        <p className="text-sm text-slate">Write them in the box at Conclude so they are kept with the meeting.</p>
      </Part>

      <Part id="todos">
        {can("todos") ? (
          <>
        <p className="mb-2 text-sm text-slate">{rate.percent === null ? "None were due in the last 7 days." : `${rate.done} of ${rate.total} due in the last 7 days done on time: ${rate.percent}%.`}</p>
        {reviewTodos.length === 0 ? (
          <Empty>No to-dos.</Empty>
        ) : (
          <ul className="rounded-lg border border-line">
            {reviewTodos.map((todo) => (
              <TodoRow key={todo.id} todo={todo} people={todoOwners} today={today} />
            ))}
          </ul>
        )}
          </>
        ) : (
          <NotShared />
        )}
      </Part>

      <Part id="ids">
        {can("issues") ? (
          <>
        <h3 className="text-sm font-semibold">Top three</h3>
        {top.length === 0 ? (
          <p className="mt-1 text-sm text-slate">
            None picked. <Link href="/admin/eos/issues" className="underline">Pick the top three on the Issues list.</Link>
          </p>
        ) : (
          <ol className="mt-2 flex flex-col gap-3">
            {top.map((issue) => (
              <li key={issue.id} className="rounded-lg border border-line p-4">
                <p className="font-medium">
                  {issue.topRank}. {issue.title}
                </p>
                {issue.details ? <p className="mt-1 text-sm whitespace-pre-line text-slate">{issue.details}</p> : null}
                <form action={solveIssueAction} className="mt-3 grid gap-3 sm:grid-cols-[2fr_2fr_1fr_auto] sm:items-end">
                  <input type="hidden" name="id" value={issue.id} />
                  <label className={labelClass}>
                    Decided
                    <input name="solution" maxLength={4000} className={fieldClass} />
                  </label>
                  {can("todos") ? (
                    <>
                      <label className={labelClass}>
                        To-do (optional)
                        <input name="todo" maxLength={200} className={fieldClass} />
                      </label>
                      <PersonSelect people={todoOwners} label="For" />
                    </>
                  ) : null}
                  <button type="submit" className={primaryButton}>
                    Solved
                  </button>
                </form>
              </li>
            ))}
          </ol>
        )}
        {shortTerm.length > 0 ? (
          <p className="mt-3 text-sm text-slate">
            {shortTerm.length} more on this quarter&apos;s list. <Link href="/admin/eos/issues" className="underline">Open the Issues list</Link>
          </p>
        ) : null}
          </>
        ) : (
          <NotShared />
        )}
      </Part>

      <Part id="conclude">
        {can("todos") ? (
          <>
        <h3 className="text-sm font-semibold">New to-dos</h3>
        <div className="mt-2">
          <AddTodoForm people={todoOwners} today={today} />
        </div>
          </>
        ) : null}
        <form action={finishMeetingAction} className="mt-6 flex flex-col gap-4 border-t border-line pt-4">
          <h3 className="text-sm font-semibold">Finish the meeting</h3>
          <label className={labelClass}>
            Customer and employee headlines
            <textarea name="headlines" maxLength={4000} className={areaClass} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className={labelClass}>
              Date
              <input type="date" name="heldOn" defaultValue={today} className={fieldClass} />
            </label>
            {people.map((person) => (
              <label key={person.key} className={labelClass}>
                {person.name}&apos;s rating (1–10)
                <input type="number" name={`rating:${person.key}`} min={1} max={10} step={1} className={fieldClass} />
              </label>
            ))}
          </div>
          <div>
            <button type="submit" className={primaryButton}>
              Save the meeting
            </button>
          </div>
        </form>
      </Part>

      <section className={cardClass}>
        <h2 className="px-5 pt-5 font-semibold">Past meetings</h2>
        {meetings.length === 0 ? (
          <Empty>None recorded yet.</Empty>
        ) : (
          <ul className="mt-2">
            {meetings.map((meeting) => (
              <li key={meeting.id} className="border-t border-line px-5 py-3 text-sm">
                <p className="flex flex-wrap justify-between gap-3">
                  <span className="font-medium">{shortDate(meeting.heldOn)}</span>
                  <span className="text-slate">
                    {averageRating(Object.values(meeting.ratings)) === null
                      ? "No ratings"
                      : `Average ${averageRating(Object.values(meeting.ratings))} · ${Object.entries(meeting.ratings)
                          .map(([key, rating]) => `${nameOf(people, key)} ${rating}`)
                          .join(", ")}`}
                  </span>
                </p>
                {meeting.headlines ? <p className="mt-1 whitespace-pre-line text-slate">{meeting.headlines}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </EosFrame>
  );
}
