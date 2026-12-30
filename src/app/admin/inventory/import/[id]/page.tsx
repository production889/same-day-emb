import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { CONDITION_LABELS, itemLabel } from "@/domain/inventory";
import { HOLD_LABELS, importTotals, isReady } from "@/domain/inventory-import";
import { requireAdmin } from "@/server/auth";
import { getImport, type StoredImportRow } from "@/server/inventory-import-db";
import { AdminShell } from "../../../admin-shell";
import { discardImportAction, saveImportAction, undoImportAction } from "../actions";
import { STATUS_LABELS, when } from "../labels";

export const metadata: Metadata = { title: "Import preview" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  saved: "Saved. Every ready row is on the shelves now.",
  discarded: "Preview discarded. Nothing was saved.",
  undone: "Import undone. Its rows were taken off the shelves and can be put back one by one.",
};
const ERRORS: Record<string, string> = {
  "not-checked": "Tick the box to say you checked the rows before saving.",
  "not-confirmed": "Tick the box to confirm before undoing.",
  "counts-differ": "The counts don't match this preview. Nothing was saved. Reload the page and check again.",
  "nothing-ready": "No row is ready, so there is nothing to save.",
  "already-saved": "This preview was already saved. Nothing was saved again.",
  "same-file": "This exact file was already saved in another import. Nothing was saved.",
  changed: "Inventory changed since this preview, and a ready row now repeats a row on the shelves or a source already entered. Nothing was saved. Preview the file again.",
  closed: "This preview was discarded or undone, so it can't be saved.",
  "not-saved": "Only a saved import can be undone.",
  "changed-since": "Some of this import's rows were recounted, used or edited since. Nothing was undone: fix those rows one by one.",
  missing: "That import wasn't found.",
};

const cell = "px-3 py-2.5 align-top";

function RowTable({ rows, held }: { rows: StoredImportRow[]; held: boolean }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-2xl border border-line bg-charcoal">
      <table className="w-full min-w-[48rem] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs font-semibold tracking-wider text-slate uppercase">
            <th className={cell}>Line</th>
            <th className={cell}>Source</th>
            <th className={cell}>{held ? "As written in the file" : "Saved as"}</th>
            <th className={cell}>Qty</th>
            <th className={cell}>Condition</th>
            <th className={cell}>Box</th>
            <th className={cell}>{held ? "Why it is held" : "Notes"}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.line} className="border-b border-line last:border-b-0">
              <td className={`${cell} tabular-nums text-slate`}>{row.line}</td>
              <td className={cell}>{row.sourceRef || <span className="text-slate">None</span>}</td>
              <td className={cell}>
                {held || row.fields === null
                  ? [row.raw.category, row.raw.style, row.raw.brand, row.raw.color, row.raw.size].filter((part) => part.trim()).join(" · ") || <span className="text-slate">Empty</span>
                  : itemLabel(row.fields)}
              </td>
              <td className={`${cell} tabular-nums`}>{held ? row.raw.qty || <span className="text-slate">Blank</span> : row.fields?.qty}</td>
              <td className={cell}>{held ? row.raw.condition || <span className="text-slate">Blank</span> : row.fields ? CONDITION_LABELS[row.fields.condition] : ""}</td>
              <td className={cell}>{held ? row.raw.location : (row.fields?.location ?? <span className="text-slate">No box</span>)}</td>
              <td className={cell}>
                {held ? (
                  <ul className="space-y-0.5 text-notice">
                    {row.holds.map((reason) => (
                      <li key={reason}>{HOLD_LABELS[reason]}</li>
                    ))}
                    {row.heldNote ? <li className="text-slate">File says: {row.heldNote}</li> : null}
                    {row.matches.map((match) => (
                      <li key={match.id}>
                        <Link href={`/admin/inventory/${match.id}`} className="text-lime hover:underline">
                          {match.removed ? "See the removed row" : "See the row on the shelves"}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  row.fields?.notes
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Every row of an import and what happens to it. Saving takes the ready rows, all or none; held rows are never saved. */
export default async function ImportPreviewPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string; error?: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getImport(id.data) : null;
  if (found === null) notFound();
  const { notice, error } = await searchParams;
  const totals = importTotals(found.rows);
  const ready = found.rows.filter(isReady);
  const held = found.rows.filter((row) => !isReady(row));

  return (
    <AdminShell active="inventory">
      <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
        <Link href="/admin/inventory/import" className="-my-2 inline-block py-2 text-sm font-semibold text-slate hover:text-lime">
          ← Imports
        </Link>
        <h1 className="display-type mt-4 text-title">{found.fileName ?? "CSV file"}</h1>
        <p className="mt-2 text-slate">
          {STATUS_LABELS[found.status]} · previewed by {found.createdBy}, {when(found.createdAt)}
          {found.savedAt ? ` · saved by ${found.savedBy}, ${when(found.savedAt)}` : ""}
          {found.undoneAt ? ` · undone by ${found.undoneBy}, ${when(found.undoneAt)}` : ""}
        </p>

        {notice && NOTICES[notice] ? (
          <p role="status" className="mt-4 font-semibold text-lime">
            {NOTICES[notice]}
          </p>
        ) : null}
        {error && ERRORS[error] ? (
          <p role="alert" className="mt-4 font-semibold text-danger">
            {ERRORS[error]}
          </p>
        ) : null}

        <dl className="mt-6 grid gap-3 sm:grid-cols-4">
          {[
            ["Rows in the file", totals.rows],
            ["Ready to save", `${totals.ready} rows · ${totals.readyPieces} pieces`],
            ["Of those", `${totals.readyNotRecorded} Not recorded · ${totals.readyZero} at 0`],
            ["Held, not saved", `${totals.held} rows · ${totals.heldPieces} pieces`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-line bg-charcoal p-4">
              <dt className="text-sm text-slate">{label}</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {totals.byReason.length > 0 ? (
          <ul className="mt-3 flex flex-wrap gap-1.5 text-xs">
            {totals.byReason.map(({ reason, rows }) => (
              <li key={reason} className="rounded-full border border-notice/40 bg-notice/10 px-2.5 py-1 text-notice">
                {HOLD_LABELS[reason]}: {rows}
              </li>
            ))}
          </ul>
        ) : null}

        {found.status === "previewed" ? (
          <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-line bg-charcoal p-6 sm:flex-row sm:items-end sm:justify-between">
            {totals.ready === 0 ? (
              <p className="text-sm">Nothing in this file is ready to save: all {totals.held} rows are held. Fix them in the file and import it again.</p>
            ) : (
              <form action={saveImportAction} className="flex flex-col gap-3">
                <input type="hidden" name="id" value={found.id} />
                <input type="hidden" name="rows" value={totals.ready} />
                <input type="hidden" name="pieces" value={totals.readyPieces} />
                <label className="flex min-h-11 items-center gap-3 text-sm">
                  <input type="checkbox" name="checked" className="size-5 shrink-0 accent-lime" />
                  I checked the {totals.ready} ready rows ({totals.readyPieces} pieces) below. Save them all; the {totals.held} held rows stay out.
                </label>
                <Button type="submit" size="md" className="self-start">
                  Save {totals.ready} rows
                </Button>
              </form>
            )}
            <form action={discardImportAction}>
              <input type="hidden" name="id" value={found.id} />
              <Button type="submit" size="md" variant="outline">
                Discard preview
              </Button>
            </form>
          </div>
        ) : null}
        {found.status === "saved" ? (
          <form action={undoImportAction} className="mt-6 flex flex-col gap-3 rounded-2xl border border-line bg-charcoal p-6">
            <input type="hidden" name="id" value={found.id} />
            <p className="text-sm text-slate">If this import was a mistake, take all of its rows off the shelves again. Only while none has been recounted, used or edited.</p>
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" name="confirm" className="size-5 shrink-0 accent-lime" />
              Take this import&apos;s {totals.ready} rows off the shelves
            </label>
            <Button type="submit" size="md" variant="outline" className="self-start">
              Undo import
            </Button>
          </form>
        ) : null}

        <section aria-labelledby="ready-heading" className="mt-8">
          <h2 id="ready-heading" className="text-lg font-semibold">
            {found.status === "saved" || found.status === "undone" ? "Rows this import saved" : "Ready to save"} ({ready.length})
          </h2>
          {ready.length > 0 ? <RowTable rows={ready} held={false} /> : <p className="mt-2 text-sm text-slate">None.</p>}
        </section>
        <section aria-labelledby="held-heading" className="mt-8">
          <h2 id="held-heading" className="text-lg font-semibold">
            Held, not saved ({held.length})
          </h2>
          {held.length > 0 ? <RowTable rows={held} held /> : <p className="mt-2 text-sm text-slate">None.</p>}
        </section>
      </div>
    </AdminShell>
  );
}
