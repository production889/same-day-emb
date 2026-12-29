"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ARTWORK_ACCEPT_ATTRIBUTE, checkOrderFileName, checkUploadTotals, type UploadPurpose } from "@/domain/artwork-files";
import { ACCEPT_ATTRIBUTE, PART_BYTES, partCount } from "@/domain/files";

import { UPLOAD_PROBLEMS } from "../upload-messages";

const TRIES = 3;

/** Sends one request, trying again if the connection drops or the site has a passing error. */
async function send<T>(url: string, init: RequestInit): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch(url, init).catch(() => null);
    if (response?.ok) return response.json() as Promise<T>;
    if (attempt < TRIES && (response === null || response.status >= 500)) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      continue;
    }
    const body = (await response?.json().catch(() => null)) as { error?: string } | null | undefined;
    throw new Error(body?.error ?? (response ? `The site answered with an error (${response.status}).` : "The connection dropped. Nothing was uploaded. Try again."));
  }
}

/**
 * Uploads artwork, or a version of the design, to a digitizing order. Each file goes in parts, because
 * Vercel refuses requests over 4.5 MB, and the order gets all of them or none. Without JavaScript the form
 * still posts to ./upload, for small files.
 */
export function OrderUploadForm({ orderId, purpose, label, button, buttonVariant, className, children }: { orderId: string; purpose: UploadPurpose; label: ReactNode; button: string; buttonVariant: "default" | "secondary"; className: string; children?: ReactNode }) {
  const router = useRouter();
  const [progress, setProgress] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const base = `/admin/digitizing/${orderId}/uploads`;

  async function sendFile(file: File, label: string): Promise<string> {
    setProgress(`Uploading ${label}…`);
    const { id } = await send<{ id: string }>(base, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ purpose, fileName: file.name, size: file.size }),
    });
    const parts = partCount(file.size);
    for (let part = 0; part < parts; part += 1) {
      await send(`${base}/${id}?part=${part}`, {
        method: "PUT",
        headers: { "content-type": "application/octet-stream" },
        body: file.slice(part * PART_BYTES, (part + 1) * PART_BYTES),
      });
      setProgress(`Uploading ${label}… ${Math.round(((part + 1) / parts) * 100)}%`);
    }
    return id;
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (progress !== null) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const files = fields.getAll("files").filter((entry): entry is File => typeof entry !== "string" && entry.name !== "");
    setProblem(null);
    // Checked before sending anything, so a bad file is caught at once.
    const totals = checkUploadTotals(files.map((file) => file.size));
    if (totals !== null) return setProblem(UPLOAD_PROBLEMS[totals]);
    for (const file of files) {
      const checked = checkOrderFileName(file.name, file.size, purpose);
      if (typeof checked === "string") return setProblem(`${file.name}: ${UPLOAD_PROBLEMS[checked]}`);
    }
    try {
      const ids: string[] = [];
      for (const [index, file] of files.entries()) ids.push(await sendFile(file, files.length > 1 ? `${file.name} (${index + 1} of ${files.length})` : file.name));
      setProgress("Adding the files to the order…");
      const { location } = await send<{ location: string }>(`${base}/done`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ purpose, ids, note: fields.get("note")?.toString() ?? undefined }),
      });
      form.reset();
      router.replace(location, { scroll: false });
      router.refresh();
    } catch (error) {
      setProblem(error instanceof Error ? error.message : "Upload failed. Nothing was uploaded.");
    } finally {
      setProgress(null);
    }
  }

  return (
    <form action={`/admin/digitizing/${orderId}/upload`} method="post" encType="multipart/form-data" onSubmit={upload} className={className}>
      <input type="hidden" name="purpose" value={purpose} />
      <label className="flex min-w-0 flex-col gap-1.5 text-sm text-slate">
        {label}
        <input
          type="file"
          name="files"
          multiple
          required
          accept={purpose === "artwork" ? ARTWORK_ACCEPT_ATTRIBUTE : ACCEPT_ATTRIBUTE}
          className="w-full rounded-lg border border-line-strong bg-raised/60 p-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-line-strong file:px-3 file:py-1.5 file:font-semibold file:text-foreground"
        />
      </label>
      {children}
      <Button type="submit" size="md" variant={buttonVariant} className="self-start" disabled={progress !== null}>
        {progress !== null ? "Uploading…" : button}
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
