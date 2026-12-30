import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { CONDITION_LABELS, CONDITIONS } from "@/domain/inventory";
import { FILE_PROBLEM_LABELS, IMPORT_COLUMNS, MAX_IMPORT_ROWS, REQUIRED_COLUMNS, type ImportFileProblem } from "@/domain/inventory-import";
import { requireAdmin } from "@/server/auth";
import { listImports } from "@/server/inventory-import-db";
import { AdminShell } from "../../admin-shell";
import { labelClass } from "../item-fields";
import { previewImportAction } from "./actions";
import { STATUS_LABELS, when } from "./labels";

export const metadata: Metadata = { title: "Import inventory" };
export const dynamic = "force-dynamic";


/** Choose a CSV of count-sheet rows. The next page shows every row and what would happen, before anything is saved. */
export default async function ImportInventoryPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  await requireAdmin();
  const { error } = await searchParams;
  const imports = await listImports();
  const problem = error && error in FILE_PROBLEM_LABELS ? FILE_PROBLEM_LABELS[error as ImportFileProblem] : null;

  return (
    <AdminShell active="inventory">
      <div className="mx-auto max-w-4xl px-5 py-12 md:px-8">
        <Link href="/admin/inventory" className="-my-2 inline-block py-2 text-sm font-semibold text-slate hover:text-lime">
          ← All inventory
        </Link>
        <h1 className="display-type mt-4 text-title">Import count sheets</h1>
        <p className="mt-2 text-slate">
          Add many rows at once from a CSV file. You&apos;ll see every row first. Rows with anything missing, unclear or possibly counted twice
          are held and never saved; the rest are saved together, or not at all.
        </p>

        {problem ? (
          <p role="alert" className="mt-4 font-semibold text-danger">
            {problem}
          </p>
        ) : null}

        <form action={previewImportAction} className="mt-6 flex flex-col gap-4 rounded-2xl border border-line bg-charcoal p-6">
          <label className={labelClass}>
            CSV file
            <input name="file" type="file" accept=".csv,text/csv" className="text-base text-foreground file:mr-3 file:h-11 file:rounded-lg file:border file:border-line-strong file:bg-raised file:px-4 file:text-foreground" />
          </label>
          <label className={labelClass}>
            Or paste the rows, with the header line
            <Textarea name="text" rows={6} spellCheck={false} className="border-line-strong bg-raised/60 font-mono text-sm text-foreground" placeholder={`${IMPORT_COLUMNS.join(",")}`} />
          </label>
          <Button type="submit" size="md" className="self-start">
            Preview
          </Button>
        </form>

        <section aria-labelledby="format-heading" className="mt-6 rounded-2xl border border-line bg-charcoal p-6 text-sm">
          <h2 id="format-heading" className="text-lg font-semibold">
            The file
          </h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-slate">
            <li>
              First line: the column names. Needed: <span className="text-foreground">{REQUIRED_COLUMNS.join(", ")}</span>. Optional: style, brand, location, use_for,
              notes, hold.
            </li>
            <li>
              <span className="text-foreground">source_ref</span>: where the row came from, such as <span className="text-foreground">IMG_0001 row 4</span>. It is saved
              with the row, and the same source can&apos;t be entered twice.
            </li>
            <li>
              <span className="text-foreground">condition</span>: {CONDITIONS.map((condition) => CONDITION_LABELS[condition]).join(", ")}. A blank condition is held, never
              taken as New: write Not recorded when the sheet left it blank.
            </li>
            <li>
              <span className="text-foreground">qty</span>: a whole number, 0 or more. A written 0 is saved as 0. A blank or unclear count is held.
            </li>
            <li>Sizes are tidied as on the add form. When that changes how a size is written, the size as written goes in the notes.</li>
            <li>Anything in the hold column holds the row. Up to {MAX_IMPORT_ROWS} rows and 1 MB per file, saved as &quot;CSV UTF-8&quot;.</li>
          </ul>
        </section>

        {imports.length > 0 ? (
          <section aria-labelledby="recent-heading" className="mt-6">
            <h2 id="recent-heading" className="text-lg font-semibold">
              Recent imports
            </h2>
            <ul className="mt-3 divide-y divide-line rounded-2xl border border-line bg-charcoal">
              {imports.map((item) => (
                <li key={item.id} className="px-5 py-3.5 text-sm">
                  <Link href={`/admin/inventory/import/${item.id}`} className="font-semibold hover:text-lime hover:underline">
                    {item.fileName ?? "CSV file"}
                  </Link>
                  <p className="text-slate">
                    {STATUS_LABELS[item.status]} · {item.readyRows} ready ({item.readyPieces} pieces) · {item.heldRows} held · {item.createdBy}, {when(item.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </AdminShell>
  );
}
