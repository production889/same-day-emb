"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { ACCEPT_ATTRIBUTE, EMBROIDERY_ACCEPT_ATTRIBUTE, EMBROIDERY_EXTENSIONS, LIBRARY_OWNER_ID, MAX_FILES_PER_UPLOAD, PART_BYTES, formatBytes, partCount } from "@/domain/files";
import type { OwnerType } from "@/server/attachments";

import { MAX_FILE_MB, TOO_MANY, fileProblem, uploadSummary, type UploadStatus } from "./messages";

const TRIES = 3;
const EMBROIDERY_LIST = EMBROIDERY_EXTENSIONS.map((extension) => extension.toUpperCase()).join(", ");
const DROPPED = "The connection dropped, so this file wasn't saved. Try again.";

interface Row {
  key: number;
  file: File;
  status: UploadStatus;
  percent: number;
  message: string | null;
  customerCanSee: boolean;
  /** Who the file goes to, as picked when it was added. */
  owner: string;
}

/** One request, with how much of the body has gone out. Resolves to null when the connection dropped. */
function request(method: string, url: string, body: Blob | string | null, type: string | null, signal: AbortSignal, onSent?: (bytes: number) => void) {
  return new Promise<{ status: number; body: { id?: string; error?: string } | null } | null>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const finish = (settle: () => void) => {
      signal.removeEventListener("abort", abort);
      settle();
    };
    xhr.open(method, url);
    if (type) xhr.setRequestHeader("content-type", type);
    if (onSent) xhr.upload.onprogress = (event) => onSent(event.loaded);
    xhr.onload = () =>
      finish(() => {
        let parsed = null;
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          // An error page instead of an answer: the status says enough.
        }
        resolve({ status: xhr.status, body: parsed });
      });
    xhr.onerror = () => finish(() => resolve(null));
    xhr.onabort = () => finish(() => reject(new DOMException("Cancelled", "AbortError")));
    if (signal.aborted) return reject(new DOMException("Cancelled", "AbortError"));
    signal.addEventListener("abort", abort);
    xhr.send(body);
  });
}

/** Sends one request, trying again if the connection drops or the site has a passing error. */
async function send(...args: Parameters<typeof request>): Promise<{ id?: string }> {
  for (let attempt = 1; ; attempt += 1) {
    const answer = await request(...args);
    if (answer && answer.status >= 200 && answer.status < 300) return answer.body ?? {};
    if (attempt < TRIES && (answer === null || answer.status >= 500)) {
      await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
      continue;
    }
    if (answer?.status === 400 && answer.body?.error) throw new Refused(answer.body.error);
    throw new Error(answer === null ? DROPPED : (answer.body?.error ?? `The site answered with an error (${answer.status}). Try again.`));
  }
}

/** The site looked at the file and won't take it, so sending it again can't help. */
class Refused extends Error {}

const noSubscription = () => () => {};

/**
 * Adds files to an invoice, a quote or a customer. Each file is checked before it is sent, then files go one
 * at a time, each with its own progress, so one bad file doesn't stop the rest. A file goes in parts, because
 * Vercel refuses requests over 4.5 MB. The page is never left, so what is typed in a form above stays put.
 * Without JavaScript the form still posts to /admin/attachments, for small files.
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
  // False while the server renders and without JavaScript, when the plain Upload button is needed.
  const interactive = useSyncExternalStore(noSubscription, () => true, () => false);
  const [rows, setRows] = useState<Row[]>([]);
  const [customerCanSee, setCustomerCanSee] = useState(false);
  const [picked, setPicked] = useState<string>(LIBRARY_OWNER_ID);
  const [over, setOver] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const nextKey = useRef(0);
  const queue = useRef<Row[]>([]);
  const current = useRef<{ key: number; controller: AbortController } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const busy = rows.some((row) => row.status === "sending" || row.status === "waiting");
  useEffect(() => {
    if (!busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  const change = (key: number, fields: Partial<Row>) => setRows((list) => list.map((row) => (row.key === key ? { ...row, ...fields } : row)));

  async function sendFile(row: Row, signal: AbortSignal) {
    const { file, key, owner } = row;
    const { id } = await send(
      "POST",
      "/admin/attachments/uploads",
      JSON.stringify({
        ownerType: owner === LIBRARY_OWNER_ID ? "library" : ownerType,
        ownerId: owner,
        fileName: baseName ? `${baseName}${file.name.match(/\.[^.]*$/)?.[0] ?? ""}` : file.name,
        size: file.size,
        customerCanSee: row.customerCanSee,
      }),
      "application/json",
      signal,
    );
    const parts = partCount(file.size);
    for (let part = 0; part < parts; part += 1) {
      const start = part * PART_BYTES;
      await send("PUT", `/admin/attachments/uploads/${id}?part=${part}`, file.slice(start, start + PART_BYTES), "application/octet-stream", signal, (bytes) =>
        // 100% is kept for when the site has the whole file.
        change(key, { percent: Math.min(99, Math.round(((start + bytes) / file.size) * 100)) }),
      );
    }
    await send("POST", `/admin/attachments/uploads/${id}`, null, null, signal);
  }

  async function run() {
    if (current.current !== null) return;
    for (let row = queue.current.shift(); row; row = queue.current.shift()) {
      const controller = new AbortController();
      current.current = { key: row.key, controller };
      change(row.key, { status: "sending", percent: 0, message: null });
      try {
        await sendFile(row, controller.signal);
        change(row.key, { status: "done", percent: 100 });
        // Shows the file in the list above. Text typed on the page is kept.
        router.refresh();
      } catch (error) {
        if (!controller.signal.aborted) change(row.key, { status: error instanceof Refused ? "refused" : "failed", message: error instanceof Error ? error.message : DROPPED });
        // Cancelled at the very end, the file may already be saved: the list above says which.
        else router.refresh();
      }
      current.current = null;
    }
  }

  function add(files: File[]) {
    setProblem(null);
    // An older message in the address, from a removed file say, no longer fits.
    const address = new URL(window.location.href);
    if (address.searchParams.has("files")) {
      address.searchParams.delete("files");
      router.replace(`${address.pathname}${address.search}#files`, { scroll: false });
    }
    if (files.length === 0) return;
    if (files.length > MAX_FILES_PER_UPLOAD) return setProblem(TOO_MANY);
    const added = files.map((file): Row => {
      const refused = fileProblem(file.name, file.size, embroideryOnly);
      return { key: nextKey.current++, file, status: refused ? "refused" : "waiting", percent: 0, message: refused, customerCanSee, owner: customers ? picked : ownerId };
    });
    setRows((list) => [...list, ...added]);
    queue.current.push(...added.filter((row) => row.status === "waiting"));
    void run();
  }

  function remove(row: Row) {
    queue.current = queue.current.filter((waiting) => waiting.key !== row.key);
    if (current.current?.key === row.key) current.current.controller.abort();
    setRows((list) => list.filter((other) => other.key !== row.key));
  }

  function tryAgain(row: Row) {
    change(row.key, { status: "waiting", message: null, percent: 0 });
    queue.current.push(row);
    void run();
  }

  function drop(event: DragEvent) {
    event.preventDefault();
    setOver(false);
    add([...event.dataTransfer.files]);
  }

  const submit = (event: FormEvent) => event.preventDefault();

  return (
    <form action="/admin/attachments" method="post" encType="multipart/form-data" onSubmit={submit} className="mt-5 flex flex-col gap-4 border-t border-line pt-5">
      <input type="hidden" name="ownerType" value={ownerType} />
      {customers ? (
        <label className="flex flex-col gap-1.5 text-sm text-slate">
          Customer (optional). Pick one before you choose the files.
          <select name="ownerId" value={picked} onChange={(event) => setPicked(event.target.value)} className="h-11 max-w-xl rounded-lg border border-line-strong bg-raised/60 px-3 text-base text-foreground">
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
      {ownerType === "quote" ? (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" name="customerCanSee" value="yes" checked={customerCanSee} onChange={(event) => setCustomerCanSee(event.target.checked)} className="mt-1" />
          <span>
            Show images on the customer&apos;s quote page
            <span className="block text-slate">Tick this before you choose the files.</span>
          </span>
        </label>
      ) : null}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        className={`flex flex-wrap items-center gap-4 rounded-xl border border-dashed p-4 ${over ? "border-lime bg-raised" : "border-line-strong"}`}
      >
        <input
          ref={input}
          type="file"
          name="files"
          multiple
          accept={embroideryOnly ? EMBROIDERY_ACCEPT_ATTRIBUTE : ACCEPT_ATTRIBUTE}
          aria-label="Choose files"
          hidden={interactive}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            add(files);
          }}
          className="max-w-full text-sm"
        />
        {interactive ? (
          <Button type="button" size="md" variant="secondary" onClick={() => input.current?.click()}>
            Choose files
          </Button>
        ) : (
          <Button type="submit" size="md" variant="secondary">
            Upload
          </Button>
        )}
        <div className="min-w-0 flex-1 basis-56 text-sm">
          <p>{interactive ? "Or drop them here. They upload right away." : "Choose files, then upload."}</p>
          <p className="text-slate">{embroideryOnly ? `Embroidery files: ${EMBROIDERY_LIST}.` : "PNG, JPG, PDF, DST, EMB, PES, AI, EPS or SVG."} Up to {MAX_FILE_MB} MB each.</p>
        </div>
      </div>
      {problem !== null ? (
        <p role="alert" className="text-sm font-semibold text-danger">
          {problem}
        </p>
      ) : null}
      {rows.length > 0 ? (
        <>
          <p role="status" className="text-sm font-semibold">
            {uploadSummary(rows.map((row) => row.status))}
            {busy ? <span className="font-normal text-slate"> Keep this page open.</span> : null}
          </p>
          <ul aria-label="Uploads" className="flex flex-col divide-y divide-line rounded-xl border border-line">
            {rows.map((row) => (
              <UploadRow key={row.key} row={row} onRemove={() => remove(row)} onTryAgain={() => tryAgain(row)} />
            ))}
          </ul>
        </>
      ) : null}
    </form>
  );
}

function UploadRow({ row, onRemove, onTryAgain }: { row: Row; onRemove: () => void; onTryAgain: () => void }) {
  const { file, status, percent, message } = row;
  const stuck = status === "refused" || status === "failed";
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 basis-56 text-sm">
        <p className="font-semibold break-words">
          {file.name} <span className="font-normal text-slate">{formatBytes(file.size)}</span>
        </p>
        <p role={stuck ? "alert" : undefined} className={stuck ? "text-danger" : status === "done" ? "text-lime" : "text-slate"}>
          {stuck ? message : status === "done" ? "Uploaded" : status === "sending" ? `Uploading, ${percent}%` : "Waiting for its turn"}
        </p>
        {status === "sending" ? <progress max={100} value={percent} aria-label={`Uploading ${file.name}`} className="upload-progress mt-2" /> : null}
      </div>
      <div className="flex gap-2">
        {status === "failed" ? (
          <Button type="button" size="md" variant="secondary" onClick={onTryAgain}>
            Try again
          </Button>
        ) : null}
        {status !== "done" ? (
          <Button type="button" size="md" variant="outline" onClick={onRemove} aria-label={`${stuck ? "Dismiss" : "Cancel"} ${file.name}`}>
            {stuck ? "Dismiss" : "Cancel"}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
