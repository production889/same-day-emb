"use client";

import Link from "next/link";
import { useState, type ChangeEvent } from "react";

import { Button } from "@/components/ui/button";
import { MATCHES_FILE, batchFiles, parseCsv, planImport, type CandidateMatch, type ImportGroup, type ImportPlan } from "@/domain/customer-import";
import { formatBytes, safeFileName } from "@/domain/files";

interface PickedFile {
  path: string;
  size: number;
  file: File;
}

type Row = ImportGroup<PickedFile> & { match: CandidateMatch & { files: Array<{ name: string; size: number }> } };

interface Outcome {
  state: "working" | "done" | "failed";
  text: string;
  customerId?: string;
}

const GROUPS: Array<{ status: CandidateMatch["status"]; title: string; note: string }> = [
  { status: "check", title: "Check these first", note: "Not ticked. Tick one only if you are sure." },
  { status: "new", title: "New customers", note: "They are added with the name, company, email and phone from the spreadsheet." },
  { status: "existing", title: "Already in Same Day OS", note: "Their details stay as they are. Only files are added." },
  { status: "blocked", title: "Can't be imported", note: "Fix these in the spreadsheet, then choose the folder again." },
];

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;
const title = ({ candidate }: Row) => candidate.current ?? ([candidate.name, candidate.company].filter(Boolean).join(" / ") || candidate.email || "No name");

async function readJson<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || body === null) throw new Error(body?.error ?? `The site answered with an error (${response.status}).`);
  return body;
}

export function FolderImport() {
  const [plan, setPlan] = useState<ImportPlan<PickedFile> | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [outcomes, setOutcomes] = useState<Record<string, Outcome>>({});
  const [busy, setBusy] = useState<"reading" | "importing" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [finished, setFinished] = useState<string | null>(null);

  async function chooseFolder(event: ChangeEvent<HTMLInputElement>) {
    const picked = [...(event.target.files ?? [])];
    setPlan(null);
    setRows([]);
    setOutcomes({});
    setFinished(null);
    setProblem(null);
    if (picked.length === 0) return;
    setBusy("reading");
    try {
      // The first part of each path is the chosen folder itself.
      const files = picked.map((file) => ({ path: file.webkitRelativePath.split("/").slice(1).join("/"), size: file.size, file }));
      const sheet = files.find((file) => file.path === MATCHES_FILE);
      if (!sheet) throw new Error(`${MATCHES_FILE} is not in that folder. Choose the folder it is in.`);
      const next = planImport(parseCsv(await sheet.file.text()), files);
      if (next === null) throw new Error(`${MATCHES_FILE} is missing a column. Keep the first row as it was.`);
      setPlan(next);
      if (next.groups.length === 0) return;
      const response = await fetch("/admin/customers/import/plan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ candidates: next.groups.map((group) => group.candidate) }),
      });
      const { matches } = await readJson<{ matches: Array<Row["match"] & { key: string }> }>(response);
      const byKey = new Map(matches.map((match) => [match.key, match]));
      const matched = next.groups.flatMap((group) => {
        const match = byKey.get(group.candidate.key);
        return match ? [{ ...group, match }] : [];
      });
      setRows(matched);
      setTicked(new Set(matched.filter((row) => row.match.status === "new" || row.match.status === "existing").map((row) => row.candidate.key)));
    } catch (error) {
      setPlan(null);
      setProblem(error instanceof Error ? error.message : "The folder could not be read.");
    } finally {
      setBusy(null);
    }
  }

  async function importRow(row: Row): Promise<{ added: number; alreadyThere: number; refused: string[] }> {
    const { name, company, email, phone } = row.candidate;
    let customerId = row.match.customerId;
    const total = { added: 0, alreadyThere: 0, refused: [] as string[] };
    for (const batch of batchFiles(row.files)) {
      const form = new FormData();
      form.set("customer", JSON.stringify(customerId ? { id: customerId } : { name, company, email, phone }));
      for (const { file } of batch) form.append("files", file, file.name);
      const result = await readJson<{ customerId: string | null; added: number; alreadyThere: number; refused: string[] }>(
        await fetch("/admin/customers/import/files", { method: "POST", body: form }),
      );
      customerId = result.customerId ?? customerId;
      total.added += result.added;
      total.alreadyThere += result.alreadyThere;
      total.refused.push(...result.refused);
      const text = [
        `${total.added} added`,
        total.alreadyThere ? `${total.alreadyThere} already there` : "",
        total.refused.length ? `refused: ${total.refused.join(", ")}` : "",
      ].filter(Boolean).join(", ");
      setOutcomes((current) => ({ ...current, [row.candidate.key]: { state: "working", text, customerId: customerId ?? undefined } }));
    }
    return total;
  }

  async function runImport() {
    setBusy("importing");
    setFinished(null);
    let files = 0;
    let failed = 0;
    for (const row of rows.filter((item) => ticked.has(item.candidate.key) && outcomes[item.candidate.key]?.state !== "done")) {
      const key = row.candidate.key;
      setOutcomes((current) => ({ ...current, [key]: { state: "working", text: "Uploading…" } }));
      try {
        const result = await importRow(row);
        files += result.added;
        if (result.refused.length > 0) failed += 1;
        setOutcomes((current) => ({ ...current, [key]: { ...current[key], text: current[key]?.text ?? "", state: result.refused.length > 0 ? "failed" : "done" } }));
      } catch (error) {
        failed += 1;
        const text = error instanceof Error ? error.message : "Upload failed.";
        setOutcomes((current) => ({ ...current, [key]: { ...current[key], state: "failed", text } }));
      }
    }
    setFinished(`${plural(files, "file")} added.${failed ? ` ${plural(failed, "customer")} had a problem: press Import to try again. Files already saved are not added twice.` : ""}`);
    setBusy(null);
  }

  const toggle = (key: string) =>
    setTicked((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });

  const chosen = rows.filter((row) => ticked.has(row.candidate.key) && outcomes[row.candidate.key]?.state !== "done");
  const chosenFiles = chosen.flatMap((row) => row.files);
  const alreadyThere = (row: Row) => row.files.filter(({ file, size }) => row.match.files.some((saved) => saved.name === safeFileName(file.name) && saved.size === size)).length;

  return (
    <div className="mt-8 flex flex-col gap-6">
      <label className="flex flex-col gap-2 rounded-xl border border-line bg-charcoal p-5 md:p-6 text-sm text-slate">
        Folder. Your browser may ask to upload everything in it: that only lets this page read the folder.
        <input
          type="file"
          multiple
          disabled={busy !== null}
          onChange={chooseFolder}
          {...{ webkitdirectory: "" }}
          className="rounded-lg border border-line-strong bg-raised/60 p-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-lime file:px-3 file:py-1.5 file:font-semibold file:text-ink"
        />
      </label>

      {busy === "reading" ? <p role="status">Reading the folder…</p> : null}
      {problem ? <p role="alert" className="font-semibold text-danger">{problem}</p> : null}

      {plan ? (
        <>
          <p className="text-sm text-slate">
            {plural(plan.notSure, "row")} not marked Sure {plan.notSure === 1 ? "was" : "were"} left out.
            {plan.groups.length === 0 ? " There is nothing to import." : ""}
          </p>
          {plan.problems.length > 0 ? (
            <details className="rounded-xl border border-line bg-charcoal p-5 md:p-6">
              <summary className="cursor-pointer font-semibold">{plural(plan.problems.length, "file")} marked Sure can&apos;t be imported</summary>
              <ul className="mt-3 flex flex-col gap-1 text-sm">
                {plan.problems.map((item, index) => (
                  <li key={`${index}-${item.path}`}>
                    {item.path} <span className="text-slate">· {item.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </>
      ) : null}

      {GROUPS.map(({ status, title: heading, note }) => {
        const group = rows.filter((row) => row.match.status === status);
        if (group.length === 0) return null;
        return (
          <section key={status} aria-label={heading} className="rounded-xl border border-line bg-charcoal p-5 md:p-6">
            <h2 className="text-lg font-semibold">
              {heading} · {group.length}
            </h2>
            <p className="mt-1 text-sm text-slate">{note}</p>
            <ul className="mt-4 flex flex-col divide-y divide-line">
              {group.map((row) => {
                const key = row.candidate.key;
                const outcome = outcomes[key];
                const saved = alreadyThere(row);
                return (
                  <li key={key} className="flex items-start gap-3 py-3">
                    {status === "blocked" ? null : (
                      <input
                        type="checkbox"
                        className="mt-1.5"
                        aria-label={`Import ${title(row)}`}
                        checked={ticked.has(key)}
                        disabled={busy !== null || outcome?.state === "done"}
                        onChange={() => toggle(key)}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{title(row)}</p>
                      <p className="text-sm text-slate">
                        {[row.candidate.email, row.candidate.phone].filter(Boolean).join(" · ")}
                        {status === "check" || status === "blocked" ? ` ${row.match.message}` : ""}
                      </p>
                      <details className="text-sm">
                        <summary className="cursor-pointer">
                          {plural(row.files.length, "file")}
                          {saved ? ` (${saved} already there)` : ""}
                        </summary>
                        <ul className="mt-1 text-slate">
                          {row.files.map((file) => (
                            <li key={file.path} className="break-words">{file.path}</li>
                          ))}
                        </ul>
                      </details>
                      {outcome ? (
                        <p className={`mt-1 text-sm font-semibold ${outcome.state === "failed" ? "text-danger" : outcome.state === "done" ? "text-lime" : ""}`}>
                          {outcome.text}{" "}
                          {outcome.customerId ? (
                            <Link href={`/admin/customers/${outcome.customerId}#files`} target="_blank" className="underline">
                              Open
                            </Link>
                          ) : null}
                        </p>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}

      {rows.length > 0 ? (
        <div className="sticky bottom-0 flex flex-wrap items-center gap-4 rounded-xl border border-line-strong bg-raised p-5">
          <Button type="button" size="md" disabled={busy !== null || chosen.length === 0} onClick={runImport}>
            {busy === "importing" ? "Importing…" : "Import"}
          </Button>
          <p role="status" className="text-sm">
            {finished ? `${finished} ` : ""}
            {chosen.length > 0 ? `${plural(chosen.length, "customer")}, ${plural(chosenFiles.length, "file")}, ${formatBytes(chosenFiles.reduce((sum, file) => sum + file.size, 0))} to import.` : ""}
            {busy === "importing" ? " Keep this page open." : ""}
          </p>
        </div>
      ) : null}
    </div>
  );
}
