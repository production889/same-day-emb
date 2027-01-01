import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHANGE_LABELS, COUNT_REASONS, LIMITS, REVIEW_LABELS, blanksSearchFor, itemLabel } from "@/domain/inventory";
import { requireAdmin } from "@/server/auth";
import { getInventoryItem, inventoryChoices } from "@/server/inventory-db";
import { AdminShell } from "../../admin-shell";
import { removeItemAction, restoreItemAction, saveItemAction, setCountAction } from "../actions";
import { ItemFields, PROBLEMS, fieldClass, labelClass, selectClass } from "../item-fields";

export const metadata: Metadata = { title: "Inventory item" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = {
  saved: "Saved.",
  "count-saved": "Count saved.",
  "count-same": "That's already the count. Nothing changed.",
  removed: "Removed from the shelves. It stays in the history and can be put back.",
  restored: "Put back on the shelves.",
};

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

/** One row: change its count with a reason, fix its details, take it off the shelves, and see every change. */
export default async function InventoryItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ notice?: string; error?: string }>;
}) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getInventoryItem(id.data) : null;
  if (found === null) notFound();
  const { item, history } = found;
  const { notice, error } = await searchParams;
  const choices = await inventoryChoices();
  const lookup = blanksSearchFor(item.style);
  const removed = item.removedAt !== null;

  return (
    <AdminShell active="inventory">
      <div className="mx-auto max-w-4xl px-5 py-12 md:px-8">
        <Link href="/admin/inventory" className="-my-2 inline-block py-2 text-sm font-semibold text-slate hover:text-lime">
          ← All inventory
        </Link>
        <h1 className="display-type mt-4 text-title">{itemLabel(item)}</h1>
        <p className="mt-2 text-slate">
          {item.qty} on hand · {item.location ?? "No box yet"} · last counted {when(item.countedAt)} by {item.countedBy}
          {removed ? " · removed" : ""}
        </p>
        {lookup ? (
          <p className="mt-1 text-sm">
            <Link href={lookup} className="font-semibold text-lime hover:underline">
              Look up {item.style} at S&amp;S
            </Link>{" "}
            <span className="text-slate">(their warehouse stock, not ours)</span>
          </p>
        ) : null}
        {item.reasons.length ? (
          <p className="mt-2 text-sm font-semibold text-notice">Needs review: {item.reasons.map((reason) => REVIEW_LABELS[reason]).join(", ")}</p>
        ) : null}

        {notice && NOTICES[notice] ? (
          <p role="status" className="mt-4 font-semibold text-lime">
            {NOTICES[notice]}
          </p>
        ) : null}
        {error && PROBLEMS[error] ? (
          <p role="alert" className="mt-4 font-semibold text-danger">
            {PROBLEMS[error]}
          </p>
        ) : null}

        {removed ? (
          <form action={restoreItemAction} className="mt-6 rounded-2xl border border-line bg-charcoal p-6">
            <input type="hidden" name="id" value={item.id} />
            <p className="text-sm text-slate">Removed {when(item.removedAt ?? item.updatedAt)}. Put it back to count or change it.</p>
            <Button type="submit" size="md" variant="outline" className="mt-3">
              Put back on the shelves
            </Button>
          </form>
        ) : (
          <>
            <section aria-labelledby="count-heading" className="mt-6 rounded-2xl border border-line bg-charcoal p-6">
              <h2 id="count-heading" className="text-lg font-semibold">
                Change the count
              </h2>
              <form action={setCountAction} className="mt-4 grid gap-3 sm:grid-cols-[8rem_12rem_1fr_auto] sm:items-end">
                <input type="hidden" name="id" value={item.id} />
                <input type="hidden" name="back" value={`/admin/inventory/${item.id}`} />
                <label className={labelClass}>
                  New count
                  <Input name="qty" type="number" required min={0} max={100000} step={1} inputMode="numeric" defaultValue={item.qty} className={fieldClass} />
                </label>
                <label className={labelClass}>
                  Why
                  <select name="reason" defaultValue="recounted" className={selectClass}>
                    {COUNT_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {CHANGE_LABELS[reason]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={labelClass}>
                  Note (optional)
                  <Input name="note" maxLength={LIMITS.notes} placeholder="Job, order or box it went to" autoComplete="off" className={fieldClass} />
                </label>
                <Button type="submit" size="md">
                  Save count
                </Button>
              </form>
            </section>

            <form action={saveItemAction} className="mt-6 flex flex-col gap-4 rounded-2xl border border-line bg-charcoal p-6">
              <h2 className="text-lg font-semibold">Details</h2>
              <input type="hidden" name="id" value={item.id} />
              <ItemFields item={item} choices={choices} idPrefix="edit" />
              <Button type="submit" size="md" className="self-start">
                Save details
              </Button>
            </form>

            <form action={removeItemAction} className="mt-6 flex flex-col gap-3 rounded-2xl border border-line bg-charcoal p-6 sm:flex-row sm:items-end">
              <input type="hidden" name="id" value={item.id} />
              <label className={`${labelClass} flex-1`}>
                Take it off the shelves (the sheet&apos;s crossed-out line). Why? (optional)
                <Input
                  name="note"
                  maxLength={LIMITS.notes}
                  placeholder="Moved to box 18, given away, counted twice…"
                  autoComplete="off"
                  className={fieldClass}
                />
              </label>
              <Button type="submit" size="md" variant="destructive">
                Remove row
              </Button>
            </form>
          </>
        )}

        <section aria-labelledby="history-heading" className="mt-6 rounded-2xl border border-line bg-charcoal p-6">
          <h2 id="history-heading" className="text-lg font-semibold">
            History
          </h2>
          {history.length === 0 ? (
            <p className="mt-2 text-sm text-slate">No changes yet.</p>
          ) : (
            <ol className="mt-3 flex flex-col gap-2 text-sm">
              {history.map((change, index) => (
                <li key={`${change.changedAt}-${index}`} className="flex flex-wrap gap-x-3 border-b border-line pb-2 last:border-b-0">
                  <span className="font-semibold">{CHANGE_LABELS[change.kind]}</span>
                  <span className="tabular-nums">
                    {change.qtyBefore === null || change.qtyBefore === change.qtyAfter
                      ? `${change.qtyAfter} on hand`
                      : `${change.qtyBefore} → ${change.qtyAfter}`}
                  </span>
                  <span className="text-slate">
                    {when(change.changedAt)} · {change.changedBy}
                  </span>
                  {change.note ? <span className="w-full text-slate">{change.note}</span> : null}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </AdminShell>
  );
}
