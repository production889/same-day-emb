import { Button, buttonVariants } from "@/components/ui/button";
import { ACCEPT_ATTRIBUTE, MAX_FILES_PER_UPLOAD, formatBytes } from "@/domain/files";
import type { AttachmentRow, OwnerType } from "@/server/attachments";

import { removeAttachmentAction } from "./actions";

const RESULTS: Record<string, { text: string; good: boolean }> = {
  none: { text: "Pick a file first.", good: false },
  "too-many": { text: `Up to ${MAX_FILES_PER_UPLOAD} files at a time.`, good: false },
  type: { text: "That file type isn't allowed. Use PNG, JPG, PDF, an embroidery file (DST, EMB, PES…) or vector art (AI, EPS, SVG).", good: false },
  size: { text: "That file is over 4 MB. Make it smaller or send a link in the notes.", good: false },
  removed: { text: "File removed.", good: true },
};

export const fileUrl = (file: AttachmentRow) => `/admin/attachments/${file.id}/${encodeURIComponent(file.file_name)}`;

const KIND_LABELS = { image: "Image", pdf: "PDF", embroidery: "Embroidery file", vector: "Vector art" } as const;

/**
 * Files on an invoice, a quote or a customer: the list, with an upload button. `inherited` are files from
 * a linked quote or customer, shown here for convenience and managed on their own page.
 */
export function FilesSection({
  ownerType,
  ownerId,
  files,
  inherited = [],
  result,
}: {
  ownerType: OwnerType;
  ownerId: string;
  files: AttachmentRow[];
  inherited?: Array<{ label: string; href: string; files: AttachmentRow[] }>;
  result?: string;
}) {
  const added = result?.match(/^added-(\d+)$/);
  const message = added ? { text: `${added[1]} file${added[1] === "1" ? "" : "s"} uploaded.`, good: true } : result ? RESULTS[result] : undefined;
  return (
    <section id="files" aria-labelledby="files-heading" className="rounded-2xl border border-line bg-charcoal p-6">
      <h2 id="files-heading" className="text-lg font-semibold">
        Files
      </h2>
      {message ? (
        <p role={message.good ? "status" : "alert"} className={`mt-2 text-sm font-semibold ${message.good ? "text-lime" : "text-danger"}`}>
          {message.text}
        </p>
      ) : null}
      <FileList files={files} removable />
      {inherited
        .filter((group) => group.files.length > 0)
        .map((group) => (
          <div key={group.href} className="mt-4">
            <p className="text-sm text-slate">
              From the{" "}
              <a href={group.href} className="font-semibold text-lime hover:underline">
                {group.label}
              </a>
            </p>
            <FileList files={group.files} removable={false} />
          </div>
        ))}
      <form action="/admin/attachments" method="post" encType="multipart/form-data" className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
        <input type="hidden" name="ownerType" value={ownerType} />
        <input type="hidden" name="ownerId" value={ownerId} />
        <label className="flex flex-col gap-1.5 text-sm text-slate">
          Add files (logos, artwork, proofs, DST/EMB/PES, AI/EPS/SVG). Up to 4 MB each.
          <input
            type="file"
            name="files"
            multiple
            accept={ACCEPT_ATTRIBUTE}
            className="rounded-lg border border-line-strong bg-raised/60 p-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-line-strong file:px-3 file:py-1.5 file:font-semibold file:text-foreground"
          />
        </label>
        {ownerType === "quote" ? (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="customerCanSee" value="yes" /> Show images on the customer&apos;s quote page
          </label>
        ) : null}
        <Button type="submit" size="md" variant="secondary" className="self-start">
          Upload
        </Button>
      </form>
    </section>
  );
}

function FileList({ files, removable }: { files: AttachmentRow[]; removable: boolean }) {
  if (files.length === 0) return removable ? <p className="mt-3 text-sm text-slate">No files yet.</p> : null;
  return (
    <ul className="mt-3 flex flex-col divide-y divide-line rounded-xl border border-line">
      {files.map((file) => (
        <li key={file.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
          {file.kind === "image" ? (
            <a href={fileUrl(file)} target="_blank" rel="noreferrer" className="shrink-0">
              {/* Served by this site to signed-in staff; next/image sets an inline style the CSP blocks. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={fileUrl(file)} alt="" className="size-14 rounded-md bg-white object-contain" />
            </a>
          ) : (
            <span className="flex size-14 shrink-0 items-center justify-center rounded-md bg-raised text-xs font-semibold uppercase">{file.file_name.split(".").at(-1)}</span>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{file.file_name}</p>
            <p className="text-sm text-slate">
              {KIND_LABELS[file.kind]} · {formatBytes(file.size)}
              {file.customer_can_see ? " · customer can see it" : ""}
            </p>
          </div>
          <a href={`${fileUrl(file)}?download=1`} className={buttonVariants({ size: "md", variant: "outline" })}>
            Download
          </a>
          {removable ? (
            <form action={removeAttachmentAction} className="flex items-center gap-2">
              <input type="hidden" name="id" value={file.id} />
              <label className="flex items-center gap-1.5 text-xs text-slate">
                <input type="checkbox" name="confirm" value="yes" required /> Sure
              </label>
              <Button type="submit" size="md" variant="outline">
                Remove
              </Button>
            </form>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
