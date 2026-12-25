import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DIGITIZER_LABELS, ORDER_LABELS, ORDER_TONES, mayDo, orderRef, sizeText, type OrderAction } from "@/domain/digitizing";
import { describeDesign, sizeWarning, type Design } from "@/domain/dst";
import { ACCEPT_ATTRIBUTE, formatBytes } from "@/domain/files";
import { requireDigitizing } from "@/server/auth";
import { findExisting, getOrder, listArtworkChoices, listDigitizers, orderDesigns, type DigitizerOrder, type LibraryDesign, type OfficeOrder, type OrderEvent, type OrderFile } from "@/server/digitizing-db";

import { AdminShell } from "../../admin-shell";
import { calendarDay, timestamp } from "../../format";
import { Pill } from "../../production-ui";
import {
  addNoteAction,
  approveOrderAction,
  cancelOrderAction,
  copyArtworkAction,
  removeArtworkAction,
  reopenOrderAction,
  requestChangesAction,
  reuseDesignAction,
  saveOrderAction,
} from "../actions";

export const metadata: Metadata = { title: "Digitizing order" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  saved: "Saved.",
  sent: "Sent to the digitizer.",
  artwork: "Artwork added.",
  removed: "Artwork removed.",
  submitted: "Design uploaded. It's ready for review.",
  noted: "Note added.",
  revision: "Sent back for changes.",
  approved: "Approved. The files are on the quote or customer, and in the design library.",
  reused: "Done. The design you already had is on the job.",
  cancelled: "Cancelled.",
  reopened: "Open again. Check it over, then send it.",
};

const ERRORS: Record<string, string> = {
  title: "Give the design a name.",
  size: "Type the size in inches, like 3.5.",
  due: "That due date doesn't look right.",
  missing: "Not sent yet. Pick a digitizer, add a width or a height, and add the artwork. What you typed is saved.",
  "no-digitizer": "This order needs a digitizer first. Nothing was changed.",
  "bad-digitizer": "That digitizer's login is turned off. Pick someone else.",
  "newer-version": "A newer version just came in, so nothing was approved. Look at it below.",
  "no-dst": "Add a DST the machines can read. Nothing was uploaded.",
  "not-allowed": "This order has moved on, so that didn't happen. This is how it stands now.",
  "not-found": "That couldn't be found any more.",
  none: "Pick a file first.",
  "too-many": "Up to 10 files at a time.",
  type: "That file type isn't allowed. Use PNG, JPG, PDF, an embroidery file or vector art.",
  "too-big": "Those files are over 4 MB together. Nothing was uploaded.",
  empty: "Write a note first.",
  what: "Say what needs to change.",
  confirm: "Tick the box to confirm before cancelling.",
};

const cardClass = "rounded-xl border border-line bg-charcoal p-5 md:p-6";
const fieldClass = "h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const areaClass = "min-h-24 w-full rounded-lg border border-line-strong bg-raised/60 px-3.5 py-2.5 text-base text-foreground";
const labelClass = "flex min-w-0 flex-col gap-1.5 text-sm text-slate";
const fileClass = "w-full rounded-lg border border-line-strong bg-raised/60 p-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-line-strong file:px-3 file:py-1.5 file:font-semibold file:text-foreground";

/** One logo: what to make, the artwork, every version that came back, and the notes. For the office and its digitizer. */
export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string; error?: string; email?: string }> }) {
  const user = await requireDigitizing();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getOrder(id.data) : null;
  if (found === null) notFound();
  const { order, office, files, events } = found;
  const { notice, error, email } = await searchParams;
  const may = (action: OrderAction) => mayDo(user.role, action, order.status);
  const artwork = files.filter((file) => file.version === null);
  const versions = [...new Set(files.flatMap((file) => (file.version === null ? [] : [file.version])))].sort((a, b) => b - a);
  const [designs, digitizers, choices, existing] = await Promise.all([
    orderDesigns(order.id),
    office ? listDigitizers() : [],
    office && may("edit") ? listArtworkChoices(office) : [],
    office && may("reuse") ? findExisting(office) : [],
  ]);

  return (
    <AdminShell active="digitizing">
      <div className="mx-auto max-w-6xl px-5 py-8 md:px-8 lg:py-10">
        <Link href="/admin/digitizing" className="inline-flex min-h-10 items-center text-sm font-medium text-slate hover:text-foreground">
          ← Digitizing
        </Link>
        <header className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight break-words md:text-3xl">{order.title}</h1>
            <p className="mt-1.5 text-sm text-slate">
              {orderRef(order.number)}
              {office?.customer ? <> · {office.customer}</> : null}
              {office?.quoteId ? (
                <>
                  {" · "}
                  <Link href={`/admin/quotes/${office.quoteId}#production`} className="font-medium text-lime hover:underline">
                    Open the quote
                  </Link>
                </>
              ) : office?.customerId ? (
                <>
                  {" · "}
                  <Link href={`/admin/customers/${office.customerId}`} className="font-medium text-lime hover:underline">
                    Open the customer
                  </Link>
                </>
              ) : office ? (
                <> · Sample, no customer</>
              ) : null}
            </p>
          </div>
          <Pill tone={ORDER_TONES[order.status]}>{(office ? ORDER_LABELS : DIGITIZER_LABELS)[order.status]}</Pill>
        </header>

        {error && ERRORS[error] ? (
          <p role="alert" className="mt-5 rounded-lg border border-danger/60 bg-danger/10 px-4 py-3 text-sm text-danger">
            {ERRORS[error]}
          </p>
        ) : null}
        {notice && NOTICES[notice] ? (
          <p role="status" className="mt-5 rounded-lg border border-line-strong bg-raised/40 px-4 py-3 text-sm">
            {notice === "approved" && office && !office.quoteId && !office.customerId ? "Approved. This is a sample, so the files stay on this order." : NOTICES[notice]}
            {email === "failed" ? <span className="font-semibold text-notice"> The email about it didn&apos;t go out, so let them know yourself.</span> : null}
          </p>
        ) : null}

        <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-6">
            {existing.length > 0 ? <Existing order={order} designs={existing} /> : null}
            {versions.length > 0 ? (
              <section aria-labelledby="versions-heading" className={cardClass}>
                <h2 id="versions-heading" className="text-lg font-semibold">
                  Design
                </h2>
                {versions.map((version, index) => (
                  <Version key={version} order={order} version={version} newest={index === 0} files={files.filter((file) => file.version === version)} designs={designs} />
                ))}
                {may("approve") && order.version !== null ? (
                  <form action={approveOrderAction} className="mt-5 border-t border-line pt-5">
                    <input type="hidden" name="orderId" value={order.id} />
                    <input type="hidden" name="version" value={order.version} />
                    <Button type="submit" size="md">
                      Approve version {order.version}
                    </Button>
                  </form>
                ) : null}
                {may("revise") ? (
                  <form action={requestChangesAction} className="mt-5 flex flex-col gap-3 border-t border-line pt-5">
                    <input type="hidden" name="orderId" value={order.id} />
                    <label className={labelClass}>
                      What needs to change
                      <textarea name="body" maxLength={2000} required className={areaClass} />
                    </label>
                    <Button type="submit" size="md" variant="outline" className="self-start">
                      Send back for changes
                    </Button>
                  </form>
                ) : null}
              </section>
            ) : null}

            {may("submit") ? <Submit order={order} office={office !== null} /> : null}

            <section aria-labelledby="artwork-heading" className={cardClass}>
              <h2 id="artwork-heading" className="text-lg font-semibold">
                Artwork
              </h2>
              {artwork.length === 0 ? <p className="mt-3 text-sm text-slate">No artwork yet.</p> : <Files order={order} files={artwork} removable={office !== null && may("edit")} />}
              {office && may("edit") ? <AddArtwork order={order} choices={choices} /> : null}
            </section>

            <History events={events} />
            {may("note") ? (
              <form action={addNoteAction} className={`flex flex-col gap-3 ${cardClass}`}>
                <input type="hidden" name="orderId" value={order.id} />
                <label className={labelClass}>
                  {office ? "Note to the digitizer. They get an email." : "Question or note for the shop. They get an email."}
                  <textarea name="body" maxLength={2000} required className={areaClass} />
                </label>
                <Button type="submit" size="md" variant="secondary" className="self-start">
                  Add note
                </Button>
              </form>
            ) : null}
          </div>

          <aside className="flex min-w-0 flex-col gap-6">
            {office && may("edit") ? <DetailsForm order={office} digitizers={digitizers} canSend={may("send")} /> : <Details order={order} digitizer={office?.digitizerName ?? null} />}
            {may("cancel") ? (
              <form action={cancelOrderAction} className={`flex flex-col items-start gap-3 ${cardClass}`}>
                <input type="hidden" name="orderId" value={order.id} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="confirm" value="yes" required /> Yes, cancel this order
                </label>
                <Button type="submit" size="md" variant="outline">
                  Cancel order
                </Button>
              </form>
            ) : null}
            {may("reopen") ? (
              <form action={reopenOrderAction} className={cardClass}>
                <input type="hidden" name="orderId" value={order.id} />
                <Button type="submit" size="md" variant="outline">
                  Reopen order
                </Button>
              </form>
            ) : null}
          </aside>
        </div>
      </div>
    </AdminShell>
  );
}

function DetailsForm({ order, digitizers, canSend }: { order: OfficeOrder; digitizers: Array<{ id: string; name: string; email: string | null }>; canSend: boolean }) {
  const gone = order.digitizerId !== null && !digitizers.some((person) => person.id === order.digitizerId);
  return (
    <form action={saveOrderAction} className={`flex flex-col gap-4 ${cardClass}`}>
      <h2 className="text-lg font-semibold">Details</h2>
      <p className="text-sm text-slate">The digitizer reads all of this. Leave out prices and customer contact details.</p>
      <input type="hidden" name="orderId" value={order.id} />
      <label className={labelClass}>
        Design name
        <Input name="title" defaultValue={order.title} maxLength={120} required className={fieldClass} />
      </label>
      <label className={labelClass}>
        Digitizer
        <select name="digitizerId" defaultValue={order.digitizerId ?? ""} className={fieldClass}>
          <option value="">Pick one</option>
          {gone ? <option value={order.digitizerId ?? ""}>{order.digitizerName} (login off)</option> : null}
          {digitizers.map((person) => (
            <option key={person.id} value={person.id}>
              {person.name}
              {person.email ? "" : " (no email)"}
            </option>
          ))}
        </select>
      </label>
      {digitizers.length === 0 ? <p className="text-sm text-notice">No digitizers yet. The owner adds them on the Staff tab with the role Digitizer.</p> : null}
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>
          Width (in)
          <Input name="width" inputMode="decimal" defaultValue={order.widthIn ?? ""} maxLength={8} className={fieldClass} />
        </label>
        <label className={labelClass}>
          Height (in)
          <Input name="height" inputMode="decimal" defaultValue={order.heightIn ?? ""} maxLength={8} className={fieldClass} />
        </label>
      </div>
      <label className={labelClass}>
        Placement
        <Input name="placement" defaultValue={order.placement ?? ""} maxLength={120} className={fieldClass} />
      </label>
      <label className={labelClass}>
        Garment
        <Input name="garment" defaultValue={order.garment ?? ""} maxLength={120} className={fieldClass} />
      </label>
      <label className={labelClass}>
        Due back
        <Input name="due" type="date" defaultValue={order.due ?? ""} className={fieldClass} />
        {order.jobDue ? <span>The job is needed {calendarDay(order.jobDue)}.</span> : null}
      </label>
      <label className={labelClass}>
        Instructions
        <textarea name="instructions" defaultValue={order.instructions ?? ""} maxLength={2000} className={areaClass} />
      </label>
      <div className="flex flex-wrap gap-3">
        {canSend ? (
          <Button type="submit" size="md" name="intent" value="send">
            Send to digitizer
          </Button>
        ) : null}
        <Button type="submit" size="md" variant={canSend ? "outline" : "default"} name="intent" value="save">
          Save
        </Button>
      </div>
    </form>
  );
}

function Details({ order, digitizer }: { order: DigitizerOrder; digitizer: string | null }) {
  const rows = [
    ["Size", sizeText(order.widthIn, order.heightIn)],
    ["Placement", order.placement],
    ["Garment", order.garment],
    ["Due", order.due ? calendarDay(order.due) : null],
    ...(digitizer ? [["Digitizer", digitizer]] : []),
  ] as Array<[string, string | null]>;
  return (
    <section aria-labelledby="details-heading" className={cardClass}>
      <h2 id="details-heading" className="text-lg font-semibold">
        Details
      </h2>
      <dl className="mt-3 grid grid-cols-[6rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
        {rows.map(([term, value]) => (
          <div key={term} className="contents">
            <dt className="text-slate">{term}</dt>
            <dd className={value ? "font-medium break-words" : "text-slate"}>{value ?? "Not given"}</dd>
          </div>
        ))}
      </dl>
      {order.instructions ? <p className="mt-4 border-t border-line pt-4 text-sm break-words whitespace-pre-wrap">{order.instructions}</p> : null}
    </section>
  );
}

function Version({ order, version, newest, files, designs }: { order: DigitizerOrder; version: number; newest: boolean; files: OrderFile[]; designs: Map<string, Design> }) {
  const body = (
    <>
      {files.map((file) => {
        const design = designs.get(file.id);
        if (!design) return null;
        const warning = sizeWarning(design, order);
        return (
          <figure key={file.id} className="mt-3">
            {/* Drawn by this site from the DST; next/image sets an inline style the CSP blocks. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/admin/digitizing/files/${file.id}/preview`} alt={`Stitch drawing of ${file.file_name}`} loading="lazy" className="h-80 w-full rounded-lg bg-white object-contain p-4" />
            <figcaption className="mt-2 text-sm">
              {describeDesign(design)}
              {warning ? <span className="block font-semibold text-notice">{warning}</span> : null}
              <span className="block text-slate">Drawn from the stitches. Colors only show the color changes, not the real threads.</span>
            </figcaption>
          </figure>
        );
      })}
      <Files order={order} files={files} removable={false} />
    </>
  );
  return newest ? (
    <div className="mt-3">
      <h3 className="text-sm font-semibold">Version {version}</h3>
      {body}
    </div>
  ) : (
    <details className="mt-4 border-t border-line pt-4">
      <summary className="cursor-pointer text-sm font-semibold">Version {version}</summary>
      {body}
    </details>
  );
}

function Files({ order, files, removable }: { order: DigitizerOrder; files: OrderFile[]; removable: boolean }) {
  return (
    <ul className="mt-3 flex flex-col divide-y divide-line rounded-xl border border-line">
      {files.map((file) => (
        <li key={file.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
          {file.kind === "image" ? (
            <a href={`/admin/digitizing/files/${file.id}`} target="_blank" rel="noreferrer" className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/admin/digitizing/files/${file.id}`} alt={`Open ${file.file_name}`} loading="lazy" className="size-14 rounded-md bg-white object-contain" />
            </a>
          ) : (
            <span aria-hidden="true" className="flex size-14 shrink-0 items-center justify-center rounded-md bg-raised text-xs font-semibold uppercase">
              {file.file_name.split(".").at(-1)}
            </span>
          )}
          <div className="min-w-32 flex-1">
            <p className="truncate font-semibold">{file.file_name}</p>
            <p className="text-sm text-slate">{formatBytes(file.size)}</p>
          </div>
          <div className="flex items-center gap-2">
            <a href={`/admin/digitizing/files/${file.id}?download=1`} className={buttonVariants({ size: "md", variant: "outline" })}>
              Download
            </a>
            {removable ? (
              <form action={removeArtworkAction}>
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="fileId" value={file.id} />
                <Button type="submit" size="md" variant="ghost">
                  Remove
                </Button>
              </form>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

function AddArtwork({ order, choices }: { order: DigitizerOrder; choices: Array<{ id: string; file_name: string }> }) {
  return (
    <>
      {choices.length > 0 ? (
        <form action={copyArtworkAction} className="mt-5 border-t border-line pt-4">
          <input type="hidden" name="orderId" value={order.id} />
          <fieldset>
            <legend className="text-sm font-semibold">Already on file. Tick what the digitizer should see.</legend>
            <ul className="mt-2 flex flex-col gap-1.5">
              {choices.map((file) => (
                <li key={file.id}>
                  <label className="flex min-h-8 items-center gap-2.5 text-sm">
                    <input type="checkbox" name="attachmentId" value={file.id} />
                    <span className="min-w-0 break-words">{file.file_name}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          <Button type="submit" size="md" variant="secondary" className="mt-3">
            Add ticked files
          </Button>
        </form>
      ) : null}
      <form action={`/admin/digitizing/${order.id}/upload`} method="post" encType="multipart/form-data" className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
        <input type="hidden" name="purpose" value="artwork" />
        <label className={labelClass}>
          Upload artwork, up to 4 MB in one go
          <input type="file" name="files" multiple required accept={ACCEPT_ATTRIBUTE} className={fileClass} />
        </label>
        <Button type="submit" size="md" variant="secondary" className="self-start">
          Upload artwork
        </Button>
      </form>
    </>
  );
}

function Submit({ order, office }: { order: DigitizerOrder; office: boolean }) {
  const next = (order.version ?? 0) + 1;
  const form = (
    <form action={`/admin/digitizing/${order.id}/upload`} method="post" encType="multipart/form-data" className="mt-3 flex flex-col gap-3">
      <input type="hidden" name="purpose" value="design" />
      <label className={labelClass}>
        The DST, plus the EMB or a run sheet if you have them. Up to 4 MB in one go.
        <input type="file" name="files" multiple required accept={ACCEPT_ATTRIBUTE} className={fileClass} />
      </label>
      <label className={labelClass}>
        Note (optional)
        <textarea name="note" maxLength={2000} className={areaClass} />
      </label>
      <Button type="submit" size="md" variant={office ? "secondary" : "default"} className="self-start">
        Upload version {next}
      </Button>
    </form>
  );
  return office ? (
    <details className={cardClass}>
      <summary className="cursor-pointer font-semibold">Got the design another way? Upload it here</summary>
      {form}
    </details>
  ) : (
    <section aria-labelledby="submit-heading" className={cardClass}>
      <h2 id="submit-heading" className="text-lg font-semibold">
        {order.status === "review" ? "Replace what the shop is reviewing" : "Send your design"}
      </h2>
      {form}
    </section>
  );
}

function Existing({ order, designs }: { order: DigitizerOrder; designs: LibraryDesign[] }) {
  return (
    <section aria-labelledby="existing-heading" className="rounded-xl border border-line-strong bg-raised/30 p-5 md:p-6">
      <h2 id="existing-heading" className="text-lg font-semibold">
        Already digitized for this customer?
      </h2>
      <p className="mt-1 text-sm text-slate">Using one of these puts its DST on the job and closes this order.</p>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {designs.map((design) => (
          <li key={design.id} className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-line bg-charcoal">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/admin/digitizing/library/${design.id}/preview`} alt={`Stitch drawing of ${design.fileName}`} loading="lazy" className="h-32 w-full bg-white object-contain p-2" />
            <div className="flex flex-1 flex-col gap-1 p-3">
              <p className="text-sm font-semibold break-words">{design.fileName}</p>
              <p className="text-xs text-slate">{design.facts ? describeDesign(design.facts) : null}</p>
              <form action={reuseDesignAction} className="mt-auto pt-2">
                <input type="hidden" name="orderId" value={order.id} />
                <input type="hidden" name="attachmentId" value={design.id} />
                <Button type="submit" size="md" variant="outline">
                  Use this design
                </Button>
              </form>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function eventText(event: OrderEvent): string {
  switch (event.kind) {
    case "sent":
      return "sent the order";
    case "submitted":
      return `uploaded version ${event.version}`;
    case "revision":
      return `asked for changes to version ${event.version}`;
    case "approved":
      return `approved version ${event.version}`;
    case "reused":
      return "used a design already on file";
    case "cancelled":
      return "cancelled the order";
    case "reopened":
      return "reopened the order";
    default:
      return "wrote";
  }
}

function History({ events }: { events: OrderEvent[] }) {
  if (events.length === 0) return null;
  return (
    <section aria-labelledby="history-heading" className={cardClass}>
      <h2 id="history-heading" className="text-lg font-semibold">
        Notes and history
      </h2>
      <ol className="mt-3 flex flex-col gap-4">
        {events.map((event) => (
          <li key={event.id} className="text-sm">
            <p>
              <span className="font-semibold">{event.author_name}</span> {eventText(event)} <span className="text-slate">· {timestamp(event.created_at.toISOString())}</span>
            </p>
            {event.body ? <p className="mt-1 rounded-lg bg-raised px-3.5 py-2.5 break-words whitespace-pre-wrap">{event.body}</p> : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
