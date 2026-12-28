import type { Metadata } from "next";
import Link from "next/link";

import { L10_AGENDA, L10_MINUTES, type EosTool } from "@/domain/eos";
import { eosToolsFor, requireLeadership } from "@/server/auth";

import { EosFrame, cardClass } from "../eos-ui";

export const metadata: Metadata = { title: "EOS: start here" };
export const dynamic = "force-dynamic";

interface Lesson {
  id: EosTool;
  href: string;
  name: string;
  what: string;
  why: string;
  how: string[];
  when: string;
}

const LESSONS: Lesson[] = [
  {
    id: "scorecard",
    href: "/admin/eos/scorecard",
    name: "Scorecard",
    what: "Five to fifteen numbers, checked every week, that tell you how the shop is doing without having to dig. Each number has one owner and a goal.",
    why: "Numbers show a problem weeks before it shows up in the bank account. When a number misses its goal, you find out on Monday, not at the end of the month.",
    how: [
      "Add a measurable: what you count, who owns it, the goal, and whether the goal is a floor (at least) or a ceiling (at most).",
      "Each week, type last week's number into its cell and press Save numbers. Weeks run Monday to Sunday.",
      "Green means on goal, red means off. A red number isn't discussed on the spot: it goes on the Issues list.",
      "If a number stops being useful, take it off the Scorecard. Its past weeks are kept.",
    ],
    when: "Fill it in before the weekly Level 10 meeting.",
  },
  {
    id: "rocks",
    href: "/admin/eos/rocks",
    name: "Rocks",
    what: "The three to seven most important things to get done in the next 90 days. Company Rocks are the shop's priorities; each person also has a few of their own.",
    why: "Day-to-day work always feels urgent. Rocks make sure the few things that move the business forward actually get finished, a quarter at a time.",
    how: [
      "At the start of each quarter, agree on the company Rocks, then each person picks theirs. Each Rock has one owner.",
      "Write a Rock so anyone can tell at the end of the quarter whether it's done or not.",
      "Every week, mark each Rock On track or Off track. An off-track Rock goes on the Issues list.",
      "At the end of the quarter, mark each one Done or Not done. The goal is 80% or more done.",
    ],
    when: "Set once a quarter; reviewed every week in the Level 10.",
  },
  {
    id: "issues",
    href: "/admin/eos/issues",
    name: "Issues",
    what: "One list for every problem, idea, opportunity or open question. Anyone on the leadership team can add one at any time.",
    why: "Writing issues down keeps them from being discussed over and over in the hallway. They get solved once, in the meeting, for good.",
    how: [
      "Add an issue as soon as you notice it. Put it on This quarter if it should be solved soon, Long-term if it can wait.",
      "Before or at the start of IDS, pick the top three: the most important ones, not the easiest.",
      "Solve each with IDS: Identify the real problem underneath, Discuss it once, Solve it with a decision and usually a to-do.",
      "Press Solve it, write what was decided, and add the to-do that comes out of it. Solved issues are kept and can be reopened.",
    ],
    when: "Add any time; solved in the IDS part of the Level 10.",
  },
  {
    id: "todos",
    href: "/admin/eos/todos",
    name: "To-dos",
    what: "Small action items, each with one owner, due within seven days.",
    why: "Decisions only matter if someone does something about them. To-dos turn every solved issue into action, and the weekly check keeps everyone accountable.",
    how: [
      "Add a to-do with its owner. It's due in seven days unless you change the date.",
      "Tick the box when it's done. Late ones show in red.",
      "If it takes longer than a couple of weeks, it's probably a Rock or an issue, not a to-do.",
      "The page shows how many due in the last seven days were done on time. The goal is 90%.",
    ],
    when: "Made in the meeting; finished during the week.",
  },
  {
    id: "l10",
    href: "/admin/eos/l10",
    name: "Level 10 meeting",
    what: `The weekly leadership meeting: same day, same time, ${L10_MINUTES} minutes, always in the same order. "Level 10" means you aim to rate it 10 out of 10.`,
    why: "A short, predictable meeting where numbers, Rocks and to-dos get checked quickly, so most of the time goes to solving the most important issues.",
    how: [
      "Open the Level 10 page and press Start the meeting clock. Press Next to move through the parts; the clock turns red when a part runs long.",
      "The page shows last week's numbers, the Rocks, the to-dos and the top three issues in order, so you never switch screens.",
      "Anything that needs a discussion goes on the Issues list instead of being discussed where it came up.",
      "At Conclude, add the new to-dos, write the headlines, have each person rate the meeting 1 to 10, and press Save the meeting.",
    ],
    when: "Every week.",
  },
  {
    id: "vto",
    href: "/admin/eos/vto",
    name: "V/TO (Vision/Traction Organizer)",
    what: "Where the shop is going and how it gets there, on one page: core values, core focus, the 10-year target, the marketing strategy, the 3-year picture and the 1-year plan.",
    why: "When everyone sees the same picture of the future, day-to-day decisions line up with it without having to ask.",
    how: [
      "Fill in each section together, as the leadership team. It doesn't have to be perfect the first time.",
      "Press Save the V/TO. Each section shows who changed it last and when.",
      "The quarterly Rocks section comes from the Rocks page automatically.",
    ],
    when: "Reviewed every quarter, rewritten once a year.",
  },
  {
    id: "accountability",
    href: "/admin/eos/accountability",
    name: "Accountability Chart",
    what: "Who is accountable for what. It looks like an org chart, but it is built from seats (jobs), each with about five roles, and only then filled with people.",
    why: "When every seat has one clear owner, nothing falls through the cracks and nobody steps on anyone else's work.",
    how: [
      "Start with the Visionary and the Integrator, then the main seats under them: usually Sales and Marketing, Operations, and Finance and Admin.",
      "List each seat's roles, one per line. A seat with nobody in it shows as an open seat.",
      "Set who each seat reports to. A seat can't report to itself or to a seat under it.",
    ],
    when: "Set up once; reviewed when the team or the business changes.",
  },
];

/** What each EOS tool is, why it matters and how to use it here, for anyone new to the leadership team. */
export default async function GuidePage() {
  const user = await requireLeadership();
  const tools = await eosToolsFor(user);
  // Only the tools this person can open, so the guide never describes a page they can't reach.
  const lessons = LESSONS.filter((lesson) => tools.includes(lesson.id));
  const meets = tools.includes("l10");

  return (
    <EosFrame
      tab="guide"
      title="Start here"
      intro={`Welcome${user.role === "integrator" ? `, ${user.name}` : ""}. This page explains each EOS tool in the order you'll use them. EOS (the Entrepreneurial Operating System, from the book Traction) is how the leadership team runs the shop: the Visionary sets where the shop is going, and the Integrator runs the business day to day to get it there.`}
    >
      <section className={`${cardClass} p-5`}>
        <h2 className="font-semibold">How a week runs</h2>
        <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5 text-sm">
          {tools.includes("scorecard") ? <li>Before the meeting, each owner enters last week&apos;s numbers on the Scorecard.</li> : null}
          {tools.includes("todos") ? <li>Through the week, work through your to-dos and tick each one off when it&apos;s done. Each is due within 7 days.</li> : null}
          {tools.includes("issues") ? <li>Anyone adds problems or ideas to the Issues list as they come up.</li> : null}
          {meets ? (
            <li>
              At the weekly Level 10 meeting ({L10_MINUTES} minutes): {L10_AGENDA.map((part) => part.label).join(", ")}.
            </li>
          ) : null}
          {tools.includes("rocks") ? <li>Every 90 days, finish this quarter&apos;s Rocks and set the next ones.</li> : null}
        </ol>
        <nav aria-label="Lessons" className="mt-5 flex flex-wrap gap-2 text-sm">
          {lessons.map((lesson, index) => (
            <a key={lesson.id} href={`#${lesson.id}`} className="rounded-lg border border-line px-3 py-1.5 hover:border-line-strong">
              {index + 1}. {lesson.name}
            </a>
          ))}
        </nav>
      </section>

      {lessons.map((lesson, index) => (
        <section key={lesson.id} id={lesson.id} className={`${cardClass} scroll-mt-20 p-5`}>
          <h2 className="text-lg font-semibold">
            {index + 1}. {lesson.name}
          </h2>
          <dl className="mt-3 grid gap-4 text-sm md:grid-cols-[8rem_minmax(0,1fr)]">
            <dt className="font-semibold text-slate">What it is</dt>
            <dd>{lesson.what}</dd>
            <dt className="font-semibold text-slate">Why it matters</dt>
            <dd>{lesson.why}</dd>
            <dt className="font-semibold text-slate">How to use it</dt>
            <dd>
              <ul className="flex list-disc flex-col gap-1.5 pl-5">
                {lesson.how.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ul>
            </dd>
            <dt className="font-semibold text-slate">When</dt>
            <dd>{lesson.when}</dd>
          </dl>
          <Link href={lesson.href} className="mt-4 inline-flex h-10 items-center rounded-lg border border-line-strong px-4 text-sm font-semibold hover:bg-raised">
            Open {lesson.name} →
          </Link>
        </section>
      ))}
    </EosFrame>
  );
}
