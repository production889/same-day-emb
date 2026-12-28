import type { Metadata } from "next";

import { GOAL_DIRECTIONS, GOAL_LABELS, UNITS, UNIT_LABELS, formatValue, goalText, onGoal, recentWeeks, shortDate, type Measurable } from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { requireEosTool } from "@/server/auth";
import { leadershipPeople, listMeasurables, listScores, type Person } from "@/server/eos-db";

import { addMeasurableAction, archiveMeasurableAction, moveMeasurableAction, saveMeasurableAction, saveScoresAction } from "../actions";
import { EosFrame, Empty, PersonSelect, cardClass, fieldClass, labelClass, nameOf, primaryButton, smallButton } from "../eos-ui";

export const metadata: Metadata = { title: "Scorecard" };
export const dynamic = "force-dynamic";

const WEEKS = 13;

function MeasurableFields({ people, measurable }: { people: Person[]; measurable?: Measurable }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
      <label className={`${labelClass} lg:col-span-2`}>
        Measurable
        <input name="title" required maxLength={200} defaultValue={measurable?.title} placeholder="Quotes sent" className={fieldClass} />
      </label>
      <PersonSelect people={people} value={measurable?.who} />
      <label className={labelClass}>
        Goal
        <span className="flex gap-2">
          <select name="direction" defaultValue={measurable?.direction ?? "at-least"} className={fieldClass}>
            {GOAL_DIRECTIONS.map((direction) => (
              <option key={direction} value={direction}>
                {GOAL_LABELS[direction]}
              </option>
            ))}
          </select>
          <input name="goal" required inputMode="decimal" defaultValue={measurable?.goal} placeholder="20" className={fieldClass} />
        </span>
      </label>
      <label className={labelClass}>
        Kind of number
        <select name="unit" defaultValue={measurable?.unit ?? "number"} className={fieldClass}>
          {UNITS.map((unit) => (
            <option key={unit} value={unit}>
              {UNIT_LABELS[unit]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const cellTone = (result: boolean | null) => (result === null ? "" : result ? "bg-lime/15" : "bg-danger/15");

/** Five to fifteen weekly numbers, each with one owner and a goal, for the last 13 weeks. */
export default async function ScorecardPage() {
  await requireEosTool("scorecard");
  const weeks = recentWeeks(businessToday(), WEEKS);
  const [people, measurables, scores] = await Promise.all([leadershipPeople(), listMeasurables(), listScores(weeks)]);

  return (
    <EosFrame tab="scorecard" title="Scorecard" intro="The weekly numbers that tell you how the business is doing. Each has one owner and a goal. Weeks start on Monday. Green is on goal, red is off: drop red numbers to the Issues list.">
      <section className={cardClass}>
        {measurables.length === 0 ? (
          <Empty>No measurables yet. Add the first one below.</Empty>
        ) : (
          <form action={saveScoresAction}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] border-collapse text-sm">
                <thead className="bg-raised/40 text-xs font-semibold tracking-wide text-slate uppercase">
                  <tr>
                    <th scope="col" className="sticky left-0 bg-charcoal px-4 py-3 text-left">
                      Measurable
                    </th>
                    <th scope="col" className="px-3 py-3 text-left">
                      Who
                    </th>
                    <th scope="col" className="px-3 py-3 text-left">
                      Goal
                    </th>
                    {weeks.map((week) => (
                      <th key={week} scope="col" className="px-1 py-3 text-center whitespace-nowrap">
                        {shortDate(week)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {measurables.map((measurable) => (
                    <tr key={measurable.id} className="border-t border-line">
                      <th scope="row" className="sticky left-0 bg-charcoal px-4 py-2 text-left font-medium">
                        {measurable.title}
                      </th>
                      <td className="px-3 py-2 whitespace-nowrap text-slate">{nameOf(people, measurable.who)}</td>
                      <td className="px-3 py-2 whitespace-nowrap">{goalText(measurable)}</td>
                      {weeks.map((week) => {
                        const value = scores.get(`${measurable.id} ${week}`) ?? null;
                        return (
                          <td key={week} className={`px-1 py-1 ${cellTone(onGoal(measurable, value))}`}>
                            <input
                              name={`score:${measurable.id}:${week}`}
                              defaultValue={value === null ? "" : formatValue(value, measurable.unit)}
                              inputMode="decimal"
                              aria-label={`${measurable.title}, week of ${shortDate(week)}`}
                              className="h-9 w-20 rounded-md border border-transparent bg-transparent px-1.5 text-center tabular-nums hover:border-line-strong focus:border-line-strong"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <p className="text-sm text-slate">Type the numbers, then save. Clear a cell to remove its number.</p>
              <button type="submit" className={primaryButton}>
                Save numbers
              </button>
            </div>
          </form>
        )}
      </section>

      <section className={`${cardClass} p-5`}>
        <h2 className="font-semibold">Add a measurable</h2>
        <form action={addMeasurableAction} className="mt-4 flex flex-col gap-4">
          <MeasurableFields people={people} />
          <div>
            <button type="submit" className={primaryButton}>
              Add
            </button>
          </div>
        </form>
      </section>

      {measurables.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Change the measurables</h2>
          {measurables.map((measurable, index) => (
            <details key={measurable.id} className={`${cardClass} group`}>
              <summary className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="font-medium">{measurable.title}</span>
                <span className="text-slate">
                  {nameOf(people, measurable.who)} · {goalText(measurable)}
                </span>
              </summary>
              <div className="flex flex-col gap-4 border-t border-line p-4">
                <form action={saveMeasurableAction} className="flex flex-col gap-4">
                  <input type="hidden" name="id" value={measurable.id} />
                  <MeasurableFields people={people} measurable={measurable} />
                  <div>
                    <button type="submit" className={primaryButton}>
                      Save
                    </button>
                  </div>
                </form>
                <div className="flex flex-wrap gap-2">
                  {index > 0 ? (
                    <form action={moveMeasurableAction}>
                      <input type="hidden" name="id" value={measurable.id} />
                      <button type="submit" name="direction" value="up" className={smallButton}>
                        Move up
                      </button>
                    </form>
                  ) : null}
                  {index < measurables.length - 1 ? (
                    <form action={moveMeasurableAction}>
                      <input type="hidden" name="id" value={measurable.id} />
                      <button type="submit" name="direction" value="down" className={smallButton}>
                        Move down
                      </button>
                    </form>
                  ) : null}
                  <form action={archiveMeasurableAction}>
                    <input type="hidden" name="id" value={measurable.id} />
                    <button type="submit" className={`${smallButton} text-danger`}>
                      Take off the Scorecard
                    </button>
                  </form>
                </div>
              </div>
            </details>
          ))}
        </section>
      ) : null}
    </EosFrame>
  );
}
