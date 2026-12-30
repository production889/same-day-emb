"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { ACCEPT_ATTRIBUTE, EMBROIDERY_ACCEPT_ATTRIBUTE, EMBROIDERY_EXTENSIONS, LIBRARY_OWNER_ID, MAX_FILES_PER_UPLOAD, PART_BYTES, checkNameAndSize, partCount } from "@/domain/files";
import type { OwnerType } from "@/server/attachments";

import { MAX_FILE_MB, PROBLEMS, TOO_MANY } from "./messages";

const TRIES = 3;
const EMBROIDERY_LIST = EMBROIDERY_EXTENSIONS.map((extension) => extension.toUpperCase()).join(", ");

/** Sends one request, trying again if the connection drops or the site has a passing error. */
async function send(url: string, init: RequestInit): Promise<{ id?: string }> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, init).catch(() => null);
    if (response?.ok) return response.json();
    if (attempt < TRIES && (response === null || response.status >= 500)) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      continue;
    }
    const body = (await response?.json().catch(() => null)) as { error?: string } | null | undefined;
    throw new Error(body?.error ?? (response ? `The site answered with an error (${response.status}).` : "The connection dropped. Try again."));
  }
}

/**
 * Adds files to an invoice, a quote or a customer. Each file goes in parts, because Vercel refuses
 * requests over 4.5 MB. Without JavaScript the form still posts to /admin/attachments, for small files.
 *
 * With `customers`, staff pick the customer the files go to, or No customer to keep them in the design
 * library alone (its "Add a design"), and `embroideryOnly` takes only embroidery files, the ones the library lists.
 * With `baseName`, each file is saved under that name with its own extension, so it joins that library design.
 */
export function UploadForm({
  ownerType,
  ownerId = "",
  customers,
  embroideryOnly = false,
  baseName,
}: {
  ownerType: OwnerType;
  ownerId?: string;
  customers?: Array<{ id: string; label: string }>;
  embroideryOnly?: boolean;
  baseName?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [progress, setProgress] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function sendFile(file: File, owner: string, customerCanSee: boolean, label: string) {
    setProgress(`Uploading ${label}…`);
    const { id } = await send("/admin/attachments/uploads", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ownerType: owner === LIBRARY_OWNER_ID ? "library" : ownerType, ownerId: owner, fileName: baseName ? `${baseName}${file.name.match(/\.[^.]*$/)?.[0] ?? ""}` : file.name, size: file.size, customerCanSee }),
    });
    const parts = partCount(file.size);
    for (let part = 0; part < parts; part += 1) {
      await send(`/admin/attachments/uploads/${id}?part=${part}`, {
        method: "PUT",
        headers: { "content-type": "application/octet-stream" },
        body: file.slice(part * PART_BYTES, (part + 1) * PART_BYTES),
      });
      setProgress(`Uploading ${label}… ${Math.round(((part + 1) / parts) * 100)}%`);
    }
    await send(`/admin/attachments/uploads/${id}`, { method: "POST" });
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (progress !== null) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const files = fields.getAll("files").filter((entry): entry is File => typeof entry !== "string" && entry.name !== "");
    // Nothing was sent: say why, and drop the last upload's message from the address.
    const refuse = (text: string) => {
      setProblem(text);
      router.replace(`${pathname}#files`, { scroll: false });
    };
    setProblem(null);
    const owner = customers ? String(fields.get("ownerId") ?? LIBRARY_OWNER_ID) : ownerId;
    if (files.length === 0) return refuse(PROBLEMS.empty);
    if (files.length > MAX_FILES_PER_UPLOAD) return refuse(TOO_MANY);
    // Checked before sending anything, so one bad file doesn't leave the rest half done.
    for (const file of files) {
      const checked = checkNameAndSize(file.name, file.size);
      if (checked === "empty") return refuse(`${file.name}: the file is empty.`);
      if (typeof checked === "string") return refuse(`${file.name}: ${PROBLEMS[checked]}`);
      if (embroideryOnly && checked.kind !== "embroidery") return refuse(`${file.name}: only embroidery files go in the library (${EMBROIDERY_LIST}).`);
    }
    let added = 0;
    let failed: string | null = null;
    for (const [index, file] of files.entries()) {
      try {
        await sendFile(file, owner, fields.get("customerCanSee") === "yes", files.length > 1 ? `${file.name} (${index + 1} of ${files.length})` : file.name);
        added += 1;
      } catch (error) {
        failed = `${file.name}: ${error instanceof Error ? error.message : "Upload failed."}`;
        break;
      }
    }
    setProgress(null);
    if (failed !== null) {
      const left = files.length - added - 1;
      setProblem(`${failed}${left > 0 ? ` ${left} more ${left === 1 ? "file was" : "files were"} not sent.` : ""}`);
    }
    form.reset();
    // Shows the new list, and drops an older message from the address when nothing was added.
    router.replace(`${pathname}${added > 0 ? `?files=added-${added}` : ""}#files`, { scroll: false });
    router.refresh();
  }

  return (
    <form action="/admin/attachments" method="post" encType="multipart/form-data" onSubmit={upload} className="mt-5 flex flex-col gap-3 border-t border-line pt-4">
      <input type="hidden" name="ownerType" value={ownerType} />
      {customers ? (
        <label className="flex flex-col gap-1.5 text-sm text-slate">
          Customer (optional)
          <select name="ownerId" defaultValue={LIBRARY_OWNER_ID} className="h-11 max-w-xl rounded-lg border border-line-strong bg-raised/60 px-3 text-base text-foreground">
            <option value={LIBRARY_OWNER_ID}>No customer: keep it in the library only</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="ownerId" value={ownerId} />
      )}
      <label className="flex flex-col gap-1.5 text-sm text-slate">
        {embroideryOnly
          ? `Embroidery files (${EMBROIDERY_LIST}). Up to ${MAX_FILE_MB} MB each.`
          : `Add files (logos, artwork, proofs, DST/EMB/PES, AI/EPS/SVG). Up to ${MAX_FILE_MB} MB each.`}
        <input
          type="file"
          name="files"
          multiple
          accept={embroideryOnly ? EMBROIDERY_ACCEPT_ATTRIBUTE : ACCEPT_ATTRIBUTE}
          className="rounded-lg border border-line-strong bg-raised/60 p-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-line-strong file:px-3 file:py-1.5 file:font-semibold file:text-foreground"
        />
      </label>
      {ownerType === "quote" ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="customerCanSee" value="yes" /> Show images on the customer&apos;s quote page
        </label>
      ) : null}
      <Button type="submit" size="md" variant="secondary" className="self-start" disabled={progress !== null}>
        {progress !== null ? "Uploading…" : "Upload"}
      </Button>
      {progress !== null ? (
        <p role="status" className="text-sm">
          {progress} Keep this page open.
        </p>
      ) : null}
      {problem !== null ? (
        <p role="alert" className="text-sm font-semibold text-danger">
          {problem}
        </p>
      ) : null}
    </form>
  );
}
