import type { Metadata } from "next";
import Link from "next/link";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { describeDesign } from "@/domain/dst";
import { requireAdmin } from "@/server/auth";
import { searchLibrary, type LibraryDesign } from "@/server/digitizing-db";
import { listCustomers } from "@/server/invoice-db";

import { AdminShell } from "../../admin-shell";
import { removeAttachmentAction } from "../../attachments/actions";
import { UploadForm } from "../../attachments/upload-form";
import { ownerPage } from "../../attachments/where";
import { DigitizingTabs } from "../tabs";

export const metadata: Metadata = { title: "Design library" };
export const dynamic = "force-dynamic";

/** Every embroidery file kept on a quote, an invoice or a customer, in one searchable place. */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; files?: string }> }) {
  await requireAdmin();
  const params = await searchParams;
  const words = (params.q ?? "").trim().slice(0, 100);
  const page = Math.min(1000, Math.max(0, Number.parseInt(params.page ?? "0", 10) || 0));
  const [{ designs, more }, customers] = await Promise.all([searchLibrary(words, page), listCustomers()]);
  const added = params.files?.match(/^added-(\d+)$/)?.[1];
  const removed = params.files === "removed";
  const choices = customers.map((customer) => ({
    id: customer.id,
    label: [customer.name, customer.company, customer.email].filter((part) => part?.trim()).join(" · ") || "Unnamed customer",
  }));
  const link = (to: number) => `/admin/digitizing/library?${new URLSearchParams({ ...(words ? { q: words } : {}), ...(to > 0 ? { page: String(to) } : {}) })}`;

  return (
    <AdminShell active="digitizing">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-5 py-8 md:px-8 lg:py-10">
        <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Digitizing</h1>
        <DigitizingTabs current="library" />
        {removed ? (
          <p role="status" className="text-sm font-semibold text-lime">
            Design removed.
          </p>
        ) : null}
        <details id="files" open={added !== undefined} className="rounded-xl border border-line bg-charcoal p-5">
          <summary className="cursor-pointer font-semibold">Add a design</summary>
          <p className="mt-1 text-sm text-slate">Pick a customer to keep it on their page too, or leave No customer to keep it in this library only.</p>
          {added ? (
            <p role="status" className="mt-2 text-sm font-semibold text-lime">
              {added} {added === "1" ? "design" : "designs"} added. {added === "1" ? "It is" : "They are"} first in the list below.
            </p>
          ) : null}
          <UploadForm ownerType="customer" customers={choices} embroideryOnly />
        </details>
        <form method="get" className="flex flex-wrap items-end gap-3">
          <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-sm text-slate">
            Find a design
            <Input name="q" type="search" defaultValue={words} maxLength={100} placeholder="Customer, company, email or file name" className="h-11 max-w-xl rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground" />
          </label>
          <Button type="submit" size="md" variant="secondary">
            Search
          </Button>
        </form>
        {designs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-5 py-10 text-center text-sm text-slate">{words ? `No designs match “${words}”.` : "No embroidery files yet. Approved designs and files attached to customers, quotes and invoices show up here."}</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {designs.map((design) => (
              <DesignCard key={design.id} design={design} />
            ))}
          </ul>
        )}
        {page > 0 || more ? (
          <nav aria-label="Pages" className="flex gap-3">
            {page > 0 ? (
              <Link href={link(page - 1)} className={buttonVariants({ size: "md", variant: "outline" })}>
                Newer
              </Link>
            ) : null}
            {more ? (
              <Link href={link(page + 1)} className={buttonVariants({ size: "md", variant: "outline" })}>
                Older
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </AdminShell>
  );
}

function DesignCard({ design }: { design: LibraryDesign }) {
  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-line bg-charcoal">
      {design.facts ? (
        // Drawn by this site from the DST; next/image sets an inline style the CSP blocks.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/admin/digitizing/library/${design.drawnFrom?.id ?? design.id}/preview`} alt={`Stitch drawing of ${design.drawnFrom?.fileName ?? design.fileName}`} loading="lazy" className="h-44 w-full bg-white object-contain p-3" />
      ) : (
        <span className="flex h-44 items-center justify-center bg-raised text-lg font-semibold uppercase">{design.fileName.split(".").at(-1)}</span>
      )}
      <div className="flex flex-1 flex-col gap-1 p-4">
        <p className="font-semibold break-words">{design.fileName}</p>
        <p className="text-sm text-slate">{design.customer}</p>
        <p className="text-sm text-slate">{design.facts ? describeDesign(design.facts) : design.isDst ? "This DST can’t be read. It may be damaged." : "No drawing: upload its DST with the same name to show one"}</p>
        {design.drawnFrom ? <p className="text-xs text-slate">Drawing from {design.drawnFrom.fileName}</p> : null}
        <div className="mt-auto flex flex-wrap gap-2 pt-3">
          <a href={`/admin/attachments/${design.id}/${encodeURIComponent(design.fileName)}?download=1`} className={buttonVariants({ size: "md", variant: "outline" })}>
            Download
          </a>
          {design.ownerType === "library" ? (
            // Kept here alone, so this is the only place it can be removed.
            <form action={removeAttachmentAction} className="flex items-center gap-2">
              <input type="hidden" name="id" value={design.id} />
              <label className="flex items-center gap-1.5 text-xs text-slate">
                <input type="checkbox" name="confirm" value="yes" required /> Sure
              </label>
              <Button type="submit" size="md" variant="ghost">
                Remove
              </Button>
            </form>
          ) : (
            <Link href={ownerPage(design.ownerType, design.ownerId)} className={buttonVariants({ size: "md", variant: "ghost" })}>
              Open {design.ownerType}
            </Link>
          )}
        </div>
      </div>
    </li>
  );
}
