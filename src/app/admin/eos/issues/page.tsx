import type { Metadata } from "next";
import Link from "next/link";

import { ISSUE_LISTS, ISSUE_LIST_LABELS, shortDate, type IssueList } from "@/domain/eos";
import { eosToolsFor, requireEosTool } from "@/server/auth";
import { leadershipPeople, listOpenIssues, listSolvedIssues, todoPeople, type Issue, type Person } from "@/server/eos-db";

import { addIssueAction, deleteIssueAction, reopenIssueAction, saveIssueAction, solveIssueAction, topRankAction } from "../actions";
import { EosFrame, Empty, PersonSelect, areaClass, cardClass, fieldClass, labelClass, nameOf, primaryButton, smallButton } from "../eos-ui";

export const metadata: Metadata = { title: "Issues" };
export const dynamic = "force-dynamic";

function IssueCard({ issue, people, todoOwners, todos }: { issue: Issue; people: Person[]; todoOwners: Person[]; todos: boolean }) {
  return (
    <li className={`${cardClass} flex flex-col gap-3 p-4 ${issue.topRank !== null ? "border-lime/60" : ""}`}>
      <div className="flex items-start gap-3">
        {issue.topRank !== null ? <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-lime/15 font-semibold text-lime">{issue.topRank}</span> : null}
        <div className="min-w-0">
          <p className="font-medium">{issue.title}</p>
          <p className="text-sm text-slate">
            Raised by {nameOf(people, issue.raisedBy)} · {shortDate(issue.createdAt.slice(0, 10))}
          </p>
          {issue.details ? <p className="mt-2 text-sm whitespace-pre-line text-slate">{issue.details}</p> : null}
        </div>
      </div>
      <form action={topRankAction} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={issue.id} />
        <span className="text-sm text-slate">Top three:</span>
        {(["1", "2", "3"] as const).map((rank) => (
          <button key={rank} type="submit" name="rank" value={rank} aria-pressed={issue.topRank === Number(rank)} className={`${smallButton} ${issue.topRank === Number(rank) ? "bg-raised" : ""}`}>
            {rank}
          </button>
        ))}
        {issue.topRank !== null ? (
          <button type="submit" name="rank" value="none" className={smallButton}>
            Take out
          </button>
        ) : null}
      </form>
      <details>
        <summary className="cursor-pointer text-sm font-semibold text-lime">Solve it (IDS)</summary>
        <form action={solveIssueAction} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="id" value={issue.id} />
          <label className={labelClass}>
            What was decided (optional)
            <textarea name="solution" maxLength={4000} className={areaClass} />
          </label>
          {todos ? (
            <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
              <label className={labelClass}>
                To-do that comes out of it (optional)
                <input name="todo" maxLength={200} className={fieldClass} />
              </label>
              <PersonSelect people={todoOwners} label="To-do for" />
            </div>
          ) : null}
          <div>
            <button type="submit" className={primaryButton}>
              Mark solved
            </button>
          </div>
        </form>
      </details>
      <details>
        <summary className="cursor-pointer text-sm text-slate">Change or delete</summary>
        <form action={saveIssueAction} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="id" value={issue.id} />
          <label className={labelClass}>
            Issue
            <input name="title" required maxLength={200} defaultValue={issue.title} className={fieldClass} />
          </label>
          <label className={labelClass}>
            Details
            <textarea name="details" maxLength={4000} defaultValue={issue.details ?? ""} className={areaClass} />
          </label>
          <ListSelect value={issue.list} />
          <div>
            <button type="submit" className={primaryButton}>
              Save
            </button>
          </div>
        </form>
        <form action={deleteIssueAction} className="mt-3">
          <input type="hidden" name="id" value={issue.id} />
          <button type="submit" className={`${smallButton} text-danger`}>
            Delete this issue
          </button>
        </form>
      </details>
    </li>
  );
}

function ListSelect({ value }: { value: IssueList }) {
  return (
    <label className={labelClass}>
      List
      <select name="list" defaultValue={value} className={fieldClass}>
        {ISSUE_LISTS.map((list) => (
          <option key={list} value={list}>
            {ISSUE_LIST_LABELS[list]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Everything that needs solving. In the Level 10, pick the top three and IDS them in order. */
export default async function IssuesPage({ searchParams }: { searchParams: Promise<{ list?: string }> }) {
  const user = await requireEosTool("issues");
  const todos = (await eosToolsFor(user)).includes("todos");
  const typed = (await searchParams).list;
  const list: IssueList | "solved" = typed === "long-term" || typed === "solved" ? typed : "short-term";
  const [people, todoOwners, open, solved] = await Promise.all([leadershipPeople(), todos ? todoPeople() : Promise.resolve([]), listOpenIssues(), list === "solved" ? listSolvedIssues(50) : Promise.resolve([])]);
  const shown = open.filter((issue) => issue.list === list);
  const tabs = [...ISSUE_LISTS.map((key) => ({ key, label: `${ISSUE_LIST_LABELS[key]} (${open.filter((issue) => issue.list === key).length})` })), { key: "solved", label: "Solved" }];

  return (
    <EosFrame tab="issues" title="Issues" intro="Problems, ideas and opportunities. Identify the real issue, Discuss it once, Solve it with a to-do. Off-track Rocks and off-goal numbers belong here too.">
      <nav aria-label="Issue lists" className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <Link key={tab.key} href={`/admin/eos/issues?list=${tab.key}`} aria-current={tab.key === list ? "page" : undefined} className={`${smallButton} ${tab.key === list ? "bg-raised" : ""}`}>
            {tab.label}
          </Link>
        ))}
      </nav>

      {list === "solved" ? (
        <ul className="flex flex-col gap-2">
          {solved.length === 0 ? <Empty>Nothing solved yet.</Empty> : null}
          {solved.map((issue) => (
            <li key={issue.id} className={`${cardClass} flex flex-wrap items-start justify-between gap-3 p-4`}>
              <div className="min-w-0">
                <p className="font-medium">{issue.title}</p>
                <p className="text-sm text-slate">Solved {issue.solvedOn ? shortDate(issue.solvedOn) : ""}</p>
                {issue.solution ? <p className="mt-2 text-sm whitespace-pre-line">{issue.solution}</p> : null}
              </div>
              <form action={reopenIssueAction}>
                <input type="hidden" name="id" value={issue.id} />
                <button type="submit" className={smallButton}>
                  Reopen
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {shown.length === 0 ? <Empty>No open issues on this list.</Empty> : null}
          {shown.map((issue) => (
            <IssueCard key={issue.id} issue={issue} people={people} todoOwners={todoOwners} todos={todos} />
          ))}
        </ul>
      )}

      <section className={`${cardClass} p-5`}>
        <h2 className="font-semibold">Add an issue</h2>
        <form action={addIssueAction} className="mt-4 flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label className={labelClass}>
              Issue
              <input name="title" required maxLength={200} placeholder="Rush orders keep missing the 3 pm cutoff" className={fieldClass} />
            </label>
            <ListSelect value={list === "long-term" ? "long-term" : "short-term"} />
          </div>
          <label className={labelClass}>
            Details (optional)
            <textarea name="details" maxLength={4000} className={areaClass} />
          </label>
          <div>
            <button type="submit" className={primaryButton}>
              Add issue
            </button>
          </div>
        </form>
      </section>
    </EosFrame>
  );
}
