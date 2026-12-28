import type { Metadata } from "next";

import { possibleParents, seatTree, splitLines, type Seat, type SeatNode } from "@/domain/eos";
import { requireEosTool } from "@/server/auth";
import { listSeats } from "@/server/eos-db";

import { addSeatAction, deleteSeatAction, saveSeatAction } from "../actions";
import { EosFrame, areaClass, cardClass, fieldClass, labelClass, primaryButton, smallButton } from "../eos-ui";

export const metadata: Metadata = { title: "Accountability Chart" };
export const dynamic = "force-dynamic";

function SeatFields({ seat, parents }: { seat?: Seat; parents: Seat[] }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          Seat
          <input name="title" required maxLength={200} defaultValue={seat?.title} placeholder="Operations" className={fieldClass} />
        </label>
        <label className={labelClass}>
          Who sits in it
          <input name="person" maxLength={200} defaultValue={seat?.person} placeholder="Leave empty while it is open" className={fieldClass} />
        </label>
        <label className={labelClass}>
          Reports to
          <select name="parentId" defaultValue={seat?.parentId ?? ""} className={fieldClass}>
            <option value="">Nobody (top of the chart)</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.id}>
                {parent.title}
                {parent.person ? ` (${parent.person})` : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className={labelClass}>
        Roles, one per line (about five)
        <textarea name="duties" maxLength={4000} defaultValue={seat?.duties} className={areaClass} />
      </label>
    </>
  );
}

function SeatBox({ node, seats }: { node: SeatNode; seats: Seat[] }) {
  return (
    <li className="flex flex-col gap-3">
      <div className={`${cardClass} p-4`}>
        <p className="font-semibold">{node.title}</p>
        <p className={`text-sm ${node.person ? "" : "text-notice"}`}>{node.person || "Open seat"}</p>
        {splitLines(node.duties).length > 0 ? (
          <ul className="mt-2 list-disc pl-5 text-sm text-slate">
            {splitLines(node.duties).map((duty, index) => (
              <li key={index}>{duty}</li>
            ))}
          </ul>
        ) : null}
        <details className="mt-3">
          <summary className="cursor-pointer text-sm text-slate">Change or delete</summary>
          <form action={saveSeatAction} className="mt-3 flex flex-col gap-3">
            <input type="hidden" name="id" value={node.id} />
            <SeatFields seat={node} parents={possibleParents(seats, node.id)} />
            <div>
              <button type="submit" className={primaryButton}>
                Save
              </button>
            </div>
          </form>
          <form action={deleteSeatAction} className="mt-3">
            <input type="hidden" name="id" value={node.id} />
            <button type="submit" className={`${smallButton} text-danger`}>
              Delete this seat
            </button>
            {node.children.length > 0 ? <span className="ml-2 text-xs text-slate">The seats under it will report to the seat above.</span> : null}
          </form>
        </details>
      </div>
      {node.children.length > 0 ? (
        <ul className="ml-4 flex flex-col gap-3 border-l border-line pl-4">
          {node.children.map((child) => (
            <SeatBox key={child.id} node={child} seats={seats} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/** Who is accountable for what. The right structure first, then the right people in each seat. */
export default async function AccountabilityPage() {
  await requireEosTool("accountability");
  const seats = await listSeats();
  const tree = seatTree(seats);

  return (
    <EosFrame
      tab="accountability"
      title="Accountability Chart"
      intro="Seats, not people: each seat has about five roles and one person. Start with Visionary and Integrator, then Sales and Marketing, Operations, and Finance and Admin."
    >
      {tree.length === 0 ? (
        <p className={`${cardClass} px-5 py-8 text-center text-sm text-slate`}>No seats yet. Add the Visionary seat first, then the Integrator under it.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {tree.map((node) => (
            <SeatBox key={node.id} node={node} seats={seats} />
          ))}
        </ul>
      )}
      <section className={`${cardClass} p-5`}>
        <h2 className="font-semibold">Add a seat</h2>
        <form action={addSeatAction} className="mt-4 flex flex-col gap-3">
          <SeatFields parents={seats} />
          <div>
            <button type="submit" className={primaryButton}>
              Add seat
            </button>
          </div>
        </form>
      </section>
    </EosFrame>
  );
}
