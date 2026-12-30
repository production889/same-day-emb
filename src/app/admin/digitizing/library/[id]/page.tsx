import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Download } from "lucide-react";
import { z } from "zod";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { extensionOf } from "@/domain/design-library";
import { describeDesign } from "@/domain/dst";
import { formatBytes, LIBRARY_OWNER_ID } from "@/domain/files";
import { requireAdmin } from "@/server/auth";
import { getLibraryItem } from "@/server/digitizing-db";
import { listCustomers } from "@/server/invoice-db";

import { AdminShell } from "../../../admin-shell";
import { UploadForm } from "../../../attachments/upload-form";
import { ownerPage } from "../../../attachments/where";
import { moveDesignAction, removeDesignFileAction, renameDesignAction } from "../../actions";
import { DigitizingTabs } from "../../tabs";

export const metadata: Metadata = { title: "Design" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  renamed: "Name saved on every file of this design.",
  moved: "Customer changed.",
  "file-removed": "File removed.",
};
const ERRORS: Record<string, string> = {
  name: "Type a name with letters or digits.",
  customer: "Pick a customer, or No customer.",
  confirm: "Tick Sure first.",
  "not-found": "That file or customer is no longer here.",
  "on-a-job": "This design is kept on a quote or an invoice, so it stays with that job.",
};
const OWNER_WORDS = { customer: "customer", quote: "quote", invoice: "invoice", library: "library" } as const;

const cardClass = "rounded-xl border border-line bg-charcoal p-5";

/** One design of the library: its drawing, its files, and where to add, rename or move them. */
export default async function DesignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string; error?: string; files?: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const [design, query] = await Promise.all([getLibraryItem(id.data), searchParams]);
  if (design === null) notFound();
  const movable = design.ownerType === "customer" || design.ownerType === "library";
  const customers = movable ? await listCustomers() : [];
  const added = query.files?.match(/^added-(\d+)$/)?.[1];
  const notice = added ? `${added} ${added === "1" ? "file" : "files"} added to this design.` : query.notice ? NOTICES[query.notice] : undefined;
  const error = query.error ? ERRORS[query.error] : undefined;
  const hasDst = design.files.some((file) => file.isDst);

  return (
    <AdminShell active="digitizing">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-8 md:px-8 lg:py-10">
        <h1 className="sr-only">Design: {design.name}</h1>
        <DigitizingTabs current="library" />
        <Link href="/admin/digitizing/library" className="inline-flex items-center gap-1.5 self-start text-sm font-semibold text-slate hover:text-lime">
          <ArrowLeft className="size-4" aria-hidden />
          Design library
        </Link>
        {notice ? (
          <p role="status" className="text-sm font-semibold text-lime">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm font-semibold text-danger">
            {error}
          </p>
        ) : null}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex flex-col gap-4">
            <div className="overflow-hidden rounded-xl border border-line bg-charcoal">
              {design.drawingId ? (
                // Drawn by this site from the DST; next/image sets an inline style the CSP blocks.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/admin/digitizing/library/${design.drawingId}/preview`} alt={`Stitch drawing of ${design.name}`} className="aspect-[4/3] w-full bg-white object-contain p-6" />
              ) : (
                <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 bg-raised px-6 text-center">
                  <p className="text-lg font-semibold">No drawing yet</p>
                  <p className="max-w-sm text-sm text-slate">
                    {hasDst
                      ? "This design's DST can't be read. It may be damaged: add a good one below."
                      : "This site draws a design from its DST. EMB and the other machine formats can't be read here, so add the DST below to see the drawing."}
                  </p>
                </div>
              )}
            </div>
            <section aria-labelledby="files-heading" className={cardClass}>
              <h2 id="files-heading" className="text-lg font-semibold">
                Files
              </h2>
              <ul className="mt-3 flex flex-col divide-y divide-line">
                {design.files.map((file) => (
                  <li key={file.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="rounded-md border border-line px-2 py-0.5 text-xs font-semibold">{extensionOf(file.fileName).slice(1).toUpperCase() || "FILE"}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium break-words">{file.fileName}</span>
                      <span className="block text-xs text-slate">{formatBytes(file.size)}</span>
                    </span>
                    <a href={`/admin/attachments/${file.id}/${encodeURIComponent(file.fileName)}?download=1`} className={buttonVariants({ size: "md", variant: "outline" })}>
                      <Download className="size-4" aria-hidden />
                      Download
                    </a>
                    <form action={removeDesignFileAction} className="flex items-center gap-2">
                      <input type="hidden" name="designId" value={design.id} />
                      <input type="hidden" name="fileId" value={file.id} />
                      <label className="flex items-center gap-1.5 text-xs text-slate">
                        <input type="checkbox" name="confirm" value="yes" required /> Sure
                      </label>
                      <Button type="submit" size="md" variant="ghost">
                        Remove
                      </Button>
                    </form>
                  </li>
                ))}
              </ul>
              <div id="files" className="mt-2 border-t border-line pt-4">
                <h3 className="font-semibold">Add files to this design</h3>
                <p className="mt-1 text-sm text-slate">
                  A DST, the EMB, or another machine format. Each is saved as “{design.name}” with its own extension, so it stays with this design{hasDst ? "" : ", and a DST gives it a drawing"}.
                </p>
                <UploadForm ownerType={design.ownerType} ownerId={design.ownerId} embroideryOnly baseName={design.name} />
              </div>
            </section>
          </div>

          <div className="flex flex-col gap-4">
            <section aria-labelledby="design-heading" className={cardClass}>
              <h2 id="design-heading" className="text-xl font-semibold break-words">
                {design.name}
              </h2>
              <p className="mt-1 text-sm text-slate">{design.customer}</p>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-slate">Stitches</dt>
                  <dd className="font-semibold tabular-nums">{design.facts ? design.facts.stitches.toLocaleString("en-US") : "—"}</dd>
                </div>
                <div>
                  <dt className="text-slate">Colors</dt>
                  <dd className="font-semibold tabular-nums">{design.facts ? design.facts.colors : "—"}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-slate">Size</dt>
                  <dd className="font-semibold">{design.facts ? describeDesign(design.facts).split(" · ").at(-1) : "—"}</dd>
                </div>
              </dl>
              {design.ownerType !== "library" ? (
                <Link href={ownerPage(design.ownerType, design.ownerId)} className={`mt-4 ${buttonVariants({ size: "md", variant: "outline" })}`}>
                  Open {OWNER_WORDS[design.ownerType]}
                </Link>
              ) : null}
            </section>

            <section aria-labelledby="edit-heading" className={cardClass}>
              <h2 id="edit-heading" className="text-lg font-semibold">
                Edit
              </h2>
              <form action={renameDesignAction} className="mt-3 flex flex-col gap-2">
                <input type="hidden" name="designId" value={design.id} />
                <label className="flex flex-col gap-1.5 text-sm text-slate">
                  Name
                  <Input name="name" defaultValue={design.name} maxLength={100} required className="h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground" />
                </label>
                <p className="text-xs text-slate">Renames every file of this design. Their extensions stay.</p>
                <Button type="submit" size="md" variant="secondary" className="self-start">
                  Save name
                </Button>
              </form>
              {movable ? (
                <form action={moveDesignAction} className="mt-5 flex flex-col gap-2 border-t border-line pt-4">
                  <input type="hidden" name="designId" value={design.id} />
                  <label className="flex flex-col gap-1.5 text-sm text-slate">
                    Customer
                    <select name="customerId" defaultValue={design.ownerType === "library" ? LIBRARY_OWNER_ID : design.ownerId} className="h-11 rounded-lg border border-line-strong bg-raised/60 px-3 text-base text-foreground">
                      <option value={LIBRARY_OWNER_ID}>No customer: keep it in the library only</option>
                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {[customer.name, customer.company, customer.email].filter((part) => part?.trim()).join(" · ") || "Unnamed customer"}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" size="md" variant="secondary" className="self-start">
                    Save customer
                  </Button>
                </form>
              ) : (
                <p className="mt-5 border-t border-line pt-4 text-sm text-slate">This design is kept on a {OWNER_WORDS[design.ownerType]}, so it stays with that job. Its files can still be renamed, added or removed here.</p>
              )}
            </section>
          </div>
        </div>
      </div>
    </AdminShell>
  );
}
