import type { Metadata } from "next";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DEFAULT_LIBRARY_VIEW,
  isLibraryFiltered,
  LIBRARY_SORT_LABELS,
  LIBRARY_SORTS,
  libraryView,
  SIZE_RANGE_LABELS,
  SIZE_RANGES,
  STITCH_RANGE_LABELS,
  STITCH_RANGES,
  extensionOf,
  type LibraryView,
} from "@/domain/design-library";
import { describeDesign } from "@/domain/dst";
import { requireAdmin } from "@/server/auth";
import { searchLibrary, type LibraryItem } from "@/server/digitizing-db";
import { listCustomers } from "@/server/invoice-db";

import { AdminShell } from "../../admin-shell";
import { UploadForm } from "../../attachments/upload-form";
import { DigitizingTabs } from "../tabs";

export const metadata: Metadata = { title: "Design library" };
export const dynamic = "force-dynamic";

type Params = { q?: string; page?: string; files?: string; sort?: string; stitches?: string; size?: string; filters?: string; notice?: string };

/** The address of the library with these words, view and page. Defaults are left out. */
function libraryLink(words: string, view: LibraryView, page = 0, open = false): string {
  const params = new URLSearchParams();
  if (words) params.set("q", words);
  if (view.sort !== DEFAULT_LIBRARY_VIEW.sort) params.set("sort", view.sort);
  if (view.stitches !== DEFAULT_LIBRARY_VIEW.stitches) params.set("stitches", view.stitches);
  if (view.size !== DEFAULT_LIBRARY_VIEW.size) params.set("size", view.size);
  if (page > 0) params.set("page", String(page));
  if (open) params.set("filters", "open");
  const query = params.toString();
  return `/admin/digitizing/library${query ? `?${query}` : ""}`;
}

/** Every embroidery design kept on a quote, an invoice, a customer or the library alone, in one searchable place. */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const words = (params.q ?? "").trim().slice(0, 100);
  const view = libraryView(params);
  const page = Math.min(1000, Math.max(0, Number.parseInt(params.page ?? "0", 10) || 0));
  const [{ designs, more }, customers] = await Promise.all([searchLibrary(words, view, page), listCustomers()]);
  const added = params.files?.match(/^added-(\d+)$/)?.[1];
  const removed = params.notice === "removed" || params.files === "removed";
  const choices = customers.map((customer) => ({
    id: customer.id,
    label: [customer.name, customer.company, customer.email].filter((part) => part?.trim()).join(" · ") || "Unnamed customer",
  }));
  const filtered = isLibraryFiltered(view);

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
          <p className="mt-1 text-sm text-slate">
            Pick a customer to keep it on their page too, or leave No customer to keep it in this library only. To add a file to a design that&apos;s already here, open the design.
          </p>
          {added ? (
            <p role="status" className="mt-2 text-sm font-semibold text-lime">
              {added} {added === "1" ? "design" : "designs"} added. {added === "1" ? "It is" : "They are"} first in the list below.
            </p>
          ) : null}
          <UploadForm ownerType="customer" customers={choices} embroideryOnly />
        </details>
        <div className="flex flex-wrap items-end gap-3">
          <form method="get" className="flex min-w-60 flex-1 flex-wrap items-end gap-3">
            {view.sort !== DEFAULT_LIBRARY_VIEW.sort ? <input type="hidden" name="sort" value={view.sort} /> : null}
            {view.stitches !== DEFAULT_LIBRARY_VIEW.stitches ? <input type="hidden" name="stitches" value={view.stitches} /> : null}
            {view.size !== DEFAULT_LIBRARY_VIEW.size ? <input type="hidden" name="size" value={view.size} /> : null}
            <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-sm text-slate">
              Find a design
              <Input name="q" type="search" defaultValue={words} maxLength={100} placeholder="Customer, company, email or file name" className="h-11 max-w-xl rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground" />
            </label>
            <Button type="submit" size="md" variant="secondary">
              Search
            </Button>
          </form>
          <details className="relative" open={params.filters === "open"}>
            <summary
              aria-label="Sort and filter"
              className="relative inline-flex h-11 cursor-pointer list-none items-center gap-2 rounded-lg border border-line-strong bg-raised/60 px-3.5 text-sm font-semibold hover:bg-raised [&::-webkit-details-marker]:hidden"
            >
              <SlidersHorizontal className="size-4" aria-hidden />
              {filtered ? LIBRARY_SORT_LABELS[view.sort] : "Sort & filter"}
              {filtered ? <span className="size-2 rounded-full bg-lime" aria-label="(changed)" /> : null}
            </summary>
            <div className="absolute top-13 right-0 z-10 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-4 rounded-2xl border border-line bg-charcoal p-4 shadow-lg" aria-label="Sort and filter">
              <div className="flex items-center justify-between">
                <p className="text-base font-semibold">Sort &amp; filter</p>
                <Link href={libraryLink(words, DEFAULT_LIBRARY_VIEW, 0, true)} className="text-sm font-semibold text-lime hover:underline">
                  Reset
                </Link>
              </div>
              <Choices label="Sort by" options={LIBRARY_SORTS} labels={LIBRARY_SORT_LABELS} chosen={view.sort} link={(sort) => libraryLink(words, { ...view, sort }, 0, true)} />
              <Choices label="Stitch count" options={STITCH_RANGES} labels={STITCH_RANGE_LABELS} chosen={view.stitches} link={(stitches) => libraryLink(words, { ...view, stitches }, 0, true)} />
              <Choices label="Size" options={SIZE_RANGES} labels={SIZE_RANGE_LABELS} chosen={view.size} link={(size) => libraryLink(words, { ...view, size }, 0, true)} />
              <p className="text-xs text-slate">Stitch count and size come from a design&apos;s DST. Designs without one are left out when these filters are on, and go last when sorting by them.</p>
            </div>
          </details>
        </div>
        {designs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-5 py-10 text-center text-sm text-slate">
            {words ? `No designs match “${words}”.` : filtered ? "No designs match these filters." : "No embroidery files yet. Approved designs and files attached to customers, quotes and invoices show up here."}
          </p>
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
              <Link href={libraryLink(words, view, page - 1)} className={buttonVariants({ size: "md", variant: "outline" })}>
                Previous
              </Link>
            ) : null}
            {more ? (
              <Link href={libraryLink(words, view, page + 1)} className={buttonVariants({ size: "md", variant: "outline" })}>
                Next
              </Link>
            ) : null}
          </nav>
        ) : null}
      </div>
    </AdminShell>
  );
}

function Choices<T extends string>({ label, options, labels, chosen, link }: { label: string; options: readonly T[]; labels: Record<T, string>; chosen: T; link: (value: T) => string }) {
  return (
    <div className="flex flex-col gap-2" role="group" aria-label={label}>
      <p className="text-sm font-semibold">{label}</p>
      <div className="flex flex-wrap gap-1.5">
        {options.map((option) => (
          <Link
            key={option}
            href={link(option)}
            aria-current={option === chosen ? "true" : undefined}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${option === chosen ? "border-lime bg-lime/15 text-lime" : "border-line-strong text-foreground hover:border-lime"}`}
          >
            {labels[option]}
          </Link>
        ))}
      </div>
    </div>
  );
}

function DesignCard({ design }: { design: LibraryItem }) {
  const kinds = [...new Set(design.files.map((file) => extensionOf(file.fileName).slice(1).toUpperCase() || "FILE"))];
  return (
    <li className="min-w-0">
      <Link href={`/admin/digitizing/library/${design.id}`} className="flex h-full flex-col overflow-hidden rounded-xl border border-line bg-charcoal transition-colors hover:border-lime">
        {design.drawingId ? (
          // Drawn by this site from the DST; next/image sets an inline style the CSP blocks.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/admin/digitizing/library/${design.drawingId}/preview`} alt={`Stitch drawing of ${design.name}`} loading="lazy" className="h-44 w-full bg-white object-contain p-3" />
        ) : (
          <span className="flex h-44 flex-col items-center justify-center gap-1 bg-raised px-4 text-center">
            <span className="text-lg font-semibold">{kinds.join(" · ")}</span>
            <span className="text-xs text-slate">No drawing yet: open it to add the DST</span>
          </span>
        )}
        <span className="flex flex-1 flex-col gap-1 p-4">
          <span className="font-semibold break-words">{design.name}</span>
          <span className="text-sm text-slate">{design.customer}</span>
          <span className="text-sm text-slate">{design.facts ? describeDesign(design.facts) : "No stitch count"}</span>
          <span className="mt-auto flex flex-wrap gap-1.5 pt-2">
            {kinds.map((kind) => (
              <span key={kind} className="rounded-md border border-line px-2 py-0.5 text-xs font-semibold">
                {kind}
              </span>
            ))}
          </span>
        </span>
      </Link>
    </li>
  );
}
