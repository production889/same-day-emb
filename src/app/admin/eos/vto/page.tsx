import type { Metadata } from "next";
import Link from "next/link";

import { VTO_FIELDS, quarterLabel, quarterOf } from "@/domain/eos";
import { businessToday } from "@/domain/pricing";
import { eosToolsFor, requireEosTool } from "@/server/auth";
import { getVto, leadershipPeople, listRocks } from "@/server/eos-db";

import { saveVtoAction } from "../actions";
import { EosFrame, areaClass, cardClass, labelClass, nameOf, primaryButton } from "../eos-ui";

export const metadata: Metadata = { title: "V/TO" };
export const dynamic = "force-dynamic";

const updated = (iso: string) => new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(iso));

/** The Vision/Traction Organizer: where the shop is going and how it gets there, on one page. */
export default async function VtoPage() {
  const user = await requireEosTool("vto");
  const quarter = quarterOf(businessToday());
  const showRocks = (await eosToolsFor(user)).includes("rocks");
  const [vto, people, rocks] = await Promise.all([getVto(), leadershipPeople(), showRocks ? listRocks(quarter) : Promise.resolve([])]);
  const companyRocks = rocks.filter((rock) => rock.company);

  return (
    <EosFrame tab="vto" title="Vision/Traction Organizer" intro="Answer the eight questions, then share the vision with everyone. Review it each quarter.">
      <form action={saveVtoAction} className="flex flex-col gap-6">
        {(["vision", "traction"] as const).map((side) => (
          <section key={side} className={`${cardClass} flex flex-col gap-5 p-5`}>
            <h2 className="text-lg font-semibold">{side === "vision" ? "Vision" : "Traction"}</h2>
            {VTO_FIELDS.filter((field) => field.side === side).map((field) =>
              field.key === "quarterly-rocks" ? (
                !showRocks ? null : (
                <div key={field.key} className="flex flex-col gap-1.5 text-sm">
                  <span className="font-semibold">Company Rocks, {quarterLabel(quarter)}</span>
                  {companyRocks.length === 0 ? (
                    <span className="text-slate">None yet.</span>
                  ) : (
                    <ul className="list-disc pl-5">
                      {companyRocks.map((rock) => (
                        <li key={rock.id}>
                          {rock.title} <span className="text-slate">({nameOf(people, rock.who)})</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <Link href="/admin/eos/rocks" className="text-slate underline">
                    Change on the Rocks page
                  </Link>
                </div>
                )
              ) : (
                <label key={field.key} className={labelClass}>
                  {field.label}
                  <span className="font-normal text-slate">{field.help}</span>
                  <textarea name={field.key} maxLength={4000} defaultValue={vto[field.key]?.body ?? ""} className={areaClass} />
                  {vto[field.key] ? (
                    <span className="text-xs font-normal text-slate">
                      Last changed {updated(vto[field.key]!.updatedAt)} by {nameOf(people, vto[field.key]!.updatedBy)}
                    </span>
                  ) : null}
                </label>
              ),
            )}
          </section>
        ))}
        <div className="sticky bottom-4">
          <button type="submit" className={`${primaryButton} shadow-lg`}>
            Save the V/TO
          </button>
        </div>
      </form>
    </EosFrame>
  );
}
