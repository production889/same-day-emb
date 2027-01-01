import type { Metadata } from "next";
import Link from "next/link";

import { ROCK_LABELS, ROCK_STATUSES, isQuarter, nextQuarter, previousQuarter, quarterEnd, quarterLabel, quarterOf, rockCompletion, shortDate, type RockStatus } from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { requireEosTool } from "@/server/auth";
import { leadershipPeople, listRocks, type Person, type Rock } from "@/server/eos-db";

import { Pill } from "../../production-ui";
import { addRockAction, deleteRockAction, rockStatusAction, saveRockAction } from "../actions";
import { EosFrame, Empty, PersonSelect, areaClass, cardClass, fieldClass, labelClass, nameOf, primaryButton, smallButton } from "../eos-ui";

export const metadata: Metadata = { title: "Rocks" };
export const dynamic = "force-dynamic";

const TONES: Record<RockStatus, "good" | "danger" | "info" | "notice"> = { "on-track": "info", "off-track": "danger", done: "good", "not-done": "notice" };

function RockCard({ rock, people }: { rock: Rock; people: Person[] }) {
  return (
    <li className={`${cardClass} flex flex-col gap-3 p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{rock.title}</p>
          <p className="text-sm text-slate">
            {nameOf(people, rock.who)}
            {rock.company ? " · Company Rock" : ""}
          </p>
          {rock.details ? <p className="mt-2 text-sm whitespace-pre-line text-slate">{rock.details}</p> : null}
        </div>
        <Pill tone={TONES[rock.status]}>{ROCK_LABELS[rock.status]}</Pill>
      </div>
      <form action={rockStatusAction} className="flex flex-wrap gap-2">
        <input type="hidden" name="id" value={rock.id} />
        {ROCK_STATUSES.filter((status) => status !== rock.status).map((status) => (
          <button key={status} type="submit" name="status" value={status} className={smallButton}>
            {ROCK_LABELS[status]}
          </button>
        ))}
      </form>
      <details>
        <summary className="cursor-pointer text-sm text-slate">Change or delete</summary>
        <form action={saveRockAction} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="id" value={rock.id} />
          <input type="hidden" name="status" value={rock.status} />
          <label className={labelClass}>
            Rock
            <input name="title" required maxLength={200} defaultValue={rock.title} className={fieldClass} />
          </label>
          <PersonSelect people={people} value={rock.who} />
          <label className={labelClass}>
            Details
            <textarea name="details" maxLength={4000} defaultValue={rock.details ?? ""} className={areaClass} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="company" defaultChecked={rock.company} className="size-4" /> Company Rock
          </label>
          <div>
            <button type="submit" className={primaryButton}>
              Save
            </button>
          </div>
        </form>
        <form action={deleteRockAction} className="mt-3">
          <input type="hidden" name="id" value={rock.id} />
          <button type="submit" className={`${smallButton} text-danger`}>
            Delete this Rock
          </button>
        </form>
      </details>
    </li>
  );
}

/** Three to seven 90-day priorities a quarter, each with one owner. */
export default async function RocksPage({ searchParams }: { searchParams: Promise<{ quarter?: string }> }) {
  await requireEosTool("rocks");
  const typed = (await searchParams).quarter ?? "";
  const current = quarterOf(businessToday());
  const quarter = isQuarter(typed) ? typed : current;
  const [people, rocks] = await Promise.all([leadershipPeople(), listRocks(quarter)]);
  const rate = rockCompletion(rocks.map((rock) => rock.status));
  const company = rocks.filter((rock) => rock.company);
  const byPerson = people.map((person) => ({ person, rocks: rocks.filter((rock) => !rock.company && rock.who === person.key) }));
  const unknown = rocks.filter((rock) => !rock.company && !people.some((person) => person.key === rock.who));

  return (
    <EosFrame
      tab="rocks"
      title={`Rocks, ${quarterLabel(quarter)}`}
      intro={`Due ${shortDate(quarterEnd(quarter))}. ${rate.total === 0 ? "None set yet." : `${rate.done} of ${rate.total} done${rate.percent === null ? "" : ` (${rate.percent}%)`}. The goal is 80% or more.`}`}
      actions={
        <nav aria-label="Quarters" className="flex gap-2">
          <Link href={`/admin/eos/rocks?quarter=${previousQuarter(quarter)}`} className={smallButton}>
            ← {quarterLabel(previousQuarter(quarter))}
          </Link>
          {quarter !== current ? (
            <Link href="/admin/eos/rocks" className={smallButton}>
              This quarter
            </Link>
          ) : null}
          <Link href={`/admin/eos/rocks?quarter=${nextQuarter(quarter)}`} className={smallButton}>
            {quarterLabel(nextQuarter(quarter))} →
          </Link>
        </nav>
      }
    >
      <section className="flex flex-col gap-3">
        <h2 className="font-semibold">Company Rocks</h2>
        {company.length === 0 ? (
          <p className={`${cardClass} px-5 py-6 text-sm text-slate`}>No company Rocks for this quarter.</p>
        ) : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {company.map((rock) => (
              <RockCard key={rock.id} rock={rock} people={people} />
            ))}
          </ul>
        )}
      </section>

      {[...byPerson, ...(unknown.length > 0 ? [{ person: { key: "", name: "Former team member" }, rocks: unknown }] : [])].map(({ person, rocks: theirs }) => (
        <section key={person.key} className="flex flex-col gap-3">
          <h2 className="font-semibold">{person.name}</h2>
          {theirs.length === 0 ? (
            <p className={`${cardClass} px-5 py-6 text-sm text-slate`}>No Rocks for this quarter.</p>
          ) : (
            <ul className="grid gap-3 lg:grid-cols-2">
              {theirs.map((rock) => (
                <RockCard key={rock.id} rock={rock} people={people} />
              ))}
            </ul>
          )}
        </section>
      ))}

      <section className={`${cardClass} p-5`}>
        <h2 className="font-semibold">Add a Rock for {quarterLabel(quarter)}</h2>
        {people.length === 0 ? <Empty>Nobody to own it yet.</Empty> : null}
        <form action={addRockAction} className="mt-4 flex flex-col gap-3">
          <input type="hidden" name="quarter" value={quarter} />
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
            <label className={labelClass}>
              Rock
              <input name="title" required maxLength={200} placeholder="Launch the online store for team orders" className={fieldClass} />
            </label>
            <PersonSelect people={people} />
          </div>
          <label className={labelClass}>
            Details (optional)
            <textarea name="details" maxLength={4000} placeholder="What done looks like" className={areaClass} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="company" className="size-4" /> Company Rock (one of the shop&apos;s priorities, not only this person&apos;s)
          </label>
          <div>
            <button type="submit" className={primaryButton}>
              Add Rock
            </button>
          </div>
        </form>
      </section>
    </EosFrame>
  );
}
