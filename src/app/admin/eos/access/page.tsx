import type { Metadata } from "next";
import Link from "next/link";

import { EOS_TOOLS, EOS_TOOL_LABELS } from "@/domain/eos";
import { requireOwner } from "@/server/auth";
import { listIntegratorAccess } from "@/server/eos-db";

import { setEosAccessAction } from "../actions";
import { EosFrame, cardClass, primaryButton } from "../eos-ui";

export const metadata: Metadata = { title: "The Big Picture: who sees what" };
export const dynamic = "force-dynamic";

/** The owner chooses which EOS tools each Integrator can open. */
export default async function EosAccessPage() {
  await requireOwner();
  const integrators = await listIntegratorAccess();

  return (
    <EosFrame
      tab="access"
      title="Who sees what"
      intro="Choose which Big Picture tools each Integrator can open. You always see everything. Anything not ticked is hidden from them and can't be opened, even with a link. A new Integrator starts with To-dos only."
    >
      {integrators.length === 0 ? (
        <p className={`${cardClass} px-5 py-8 text-center text-sm text-slate`}>
          Nobody has the Integrator role yet. Add them on the{" "}
          <Link href="/admin/staff" className="underline">
            Staff
          </Link>{" "}
          tab.
        </p>
      ) : (
        integrators.map((person) => (
          <form key={person.staffId} action={setEosAccessAction} className={`${cardClass} flex flex-col gap-4 p-5`}>
            <input type="hidden" name="staffId" value={person.staffId} />
            <h2 className="font-semibold">{person.name}</h2>
            <fieldset>
              <legend className="text-sm text-slate">Can open</legend>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {EOS_TOOLS.map((tool) => (
                  <label key={tool} className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 text-sm hover:border-line-strong">
                    <input type="checkbox" name="tools" value={tool} defaultChecked={person.tools.includes(tool)} className="size-4" />
                    {EOS_TOOL_LABELS[tool]}
                  </label>
                ))}
              </div>
            </fieldset>
            <p className="text-sm text-slate">The Start here guide and the Overview only show them the tools they can open.</p>
            <div>
              <button type="submit" className={primaryButton}>
                Save for {person.name}
              </button>
            </div>
          </form>
        ))
      )}
    </EosFrame>
  );
}
