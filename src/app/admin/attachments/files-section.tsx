import { Button, buttonVariants } from "@/components/ui/button";
import { formatBytes } from "@/domain/files";
import type { AttachmentRow, OwnerType } from "@/server/attachments";

import { removeAttachmentAction } from "./actions";
import { PROBLEMS, TOO_MANY } from "./messages";
import { UploadForm } from "./upload-form";

const RESULTS: Record<string, { text: string; good: boolean }> = {
  none: { text: PROBLEMS.empty, good: false },
  "too-many": { text: TOO_MANY, good: false },
  type: { text: PROBLEMS.type, good: false },
  size: { text: PROBLEMS.size, good: false },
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
    <section id="files" aria-labelledby="files-heading" className="rounded-xl border border-line bg-charcoal p-5 md:p-6">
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
      <UploadForm ownerType={ownerType} ownerId={ownerId} />
    </section>
  );
}

function FileList({ files, removable }: { files: AttachmentRow[]; removable: boolean }) {
  if (files.length === 0) return removable ? <p className="mt-3 text-sm text-slate">No files yet. Add the logo or the DST file so production has it.</p> : null;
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
            <span className="flex size-14 shrink-0 items-center justify-center rounded-md bg-raised text-sm font-semibold uppercase">{file.file_name.split(".").at(-1)}</span>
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
              <label className="flex items-center gap-1.5 text-sm text-slate">
                <input type="checkbox" name="confirm" value="yes" required className="size-4" /> Yes, remove it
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
