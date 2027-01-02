import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";

import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CONDITION_LABELS, REVIEW_LABELS, blanksSearchFor, groupByLocation, inventoryTotals, type InventoryFields } from "@/domain/inventory";
import { requireAdmin } from "@/server/auth";
import { getInventoryItem, inventoryChoices, listInventory, type InventoryItem } from "@/server/inventory-db";
import { AdminShell } from "../admin-shell";
import { DecoSheet, DecoActions, DecoFooter, DecoTabs } from "../deco/listing";
import { backOfficeView } from "../view";
import { addItemAction, setCountAction } from "./actions";
import { ItemFields, PROBLEMS, fieldClass, labelClass, selectClass } from "./item-fields";

export const metadata: Metadata = { title: "Inventory" };
export const dynamic = "force-dynamic";

const SHOWS = {
  all: "Everything on the shelves",
  review: "Needs review",
  out: "Ran out",
  removed: "Removed",
} as const;
type Show = keyof typeof SHOWS;

const NOTICES: Record<string, string> = {
  added: "Added. The form below starts from that item, for the next size or color.",
  "count-saved": "Count saved.",
  "count-same": "That's already the count. Nothing changed.",
};

const pieces = (count: number) => `${count} ${count === 1 ? "piece" : "pieces"}`;

/** The count box and Save, as on the sheet's Qty column. Big enough to tap on a phone. */
function CountForm({ item, back }: { item: InventoryItem; back: string }) {
  return (
    <form action={setCountAction} className="flex items-center gap-2">
      <input type="hidden" name="id" value={item.id} />
      <input type="hidden" name="reason" value="recounted" />
      <input type="hidden" name="back" value={back} />
      <Input
        name="qty"
        type="number"
        min={0}
        max={100000}
        step={1}
        inputMode="numeric"
        defaultValue={item.qty}
        aria-label={`Count for ${item.category} ${item.color} ${item.size}`}
        className="h-11 w-20 border-line-strong bg-raised/60 tabular-nums md:h-9 md:w-16"
      />
      <Button type="submit" variant="outline" className="h-11 px-4 md:h-9 md:px-3">
        Save
      </Button>
    </form>
  );
}

function ReviewTags({ item }: { item: InventoryItem }) {
  if (item.reasons.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-wrap gap-1">
      {item.reasons.map((reason) => (
        <li key={reason} className="rounded-full border border-notice/40 bg-notice/10 px-2 py-0.5 text-xs text-notice">
          {REVIEW_LABELS[reason]}
        </li>
      ))}
    </ul>
  );
}

function StyleLine({ item }: { item: InventoryItem }) {
  const lookup = blanksSearchFor(item.style);
  return (
    <p className="text-slate">
      {item.style ?? "No style #"}
      {lookup ? (
        <>
          {" · "}
          <Link href={lookup} className="inline-block py-1 text-lime hover:underline md:py-0">
            S&amp;S stock
          </Link>
        </>
      ) : null}
    </p>
  );
}

function matches(item: InventoryItem, query: string): boolean {
  if (query === "") return true;
  const haystack = [item.category, item.style, item.brand, item.color, item.size, item.location, item.useFor, item.notes]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => haystack.includes(word));
}

/**
 * The shop's own shelves, as the paper count sheets list them: one row per style, color and size, grouped by
 * box. For the office only. S&S warehouse stock is on Blanks and never mixed in here.
 */
export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    location?: string;
    show?: string;
    like?: string;
    notice?: string;
    saved?: string;
    form?: string;
    error?: string;
  }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const show: Show = params.show && params.show in SHOWS ? (params.show as Show) : "all";
  const query = (params.q ?? "").trim().slice(0, 80);
  const category = (params.category ?? "").slice(0, 40);
  const location = (params.location ?? "").slice(0, 40);
  const likeId = z.uuid().safeParse(params.like);

  const deco = (await backOfficeView()) === "deco";
  const [shelves, removed, choices, like] = await Promise.all([
    listInventory(),
    show === "removed" || deco ? listInventory({ removed: true }) : Promise.resolve([]),
    inventoryChoices(),
    likeId.success ? getInventoryItem(likeId.data) : Promise.resolve(null),
  ]);
  const totals = inventoryTotals(shelves);
  const pool = show === "removed" ? removed : shelves;
  const shown = pool.filter(
    (item) =>
      matches(item, query) &&
      (category === "" || item.category === category) &&
      (location === "" || (location === "none" ? item.location === null : item.location === location)) &&
      (show !== "review" || item.reasons.length > 0) &&
      (show !== "out" || item.qty === 0),
  );
  const groups = groupByLocation(shown);
  const savedId = z.uuid().safeParse(params.saved).data ?? null;
  const filtered = query !== "" || category !== "" || location !== "" || show !== "all";
  const kept = new URLSearchParams(
    Object.entries({
      q: query,
      category,
      location,
      show: show === "all" ? "" : show,
    }).filter(([, value]) => value !== ""),
  ).toString();
  const back = kept === "" ? "/admin/inventory" : `/admin/inventory?${kept}`;
  // "Same as above": the next row starts from the one just added, with size and count left for staff.
  const start: Partial<InventoryFields> | null = like
    ? {
        ...like.item,
        size: undefined,
        qty: undefined,
        notes: null,
        flagged: false,
      }
    : null;

  const addSection = (
    <section id="add" aria-labelledby="add-heading" className="mt-8 rounded-2xl border border-line bg-charcoal p-6">
      <h2 id="add-heading" className="text-lg font-semibold">
        Add a row
      </h2>
      <p className="mt-1 text-sm text-slate">
        One line of the count sheet: one style, color and size in one box. The same item in another box is its own row.
      </p>
      {/* Shown here, not at the top: after adding, the page opens on this form, far down on a phone. */}
      {params.notice === "added" ? (
        <p role="status" className="mt-3 font-semibold text-lime">
          {NOTICES.added}
        </p>
      ) : null}
      {params.error && params.form === "add" && PROBLEMS[params.error] ? (
        <p role="alert" className="mt-3 font-semibold text-danger">
          {PROBLEMS[params.error]}
        </p>
      ) : null}
      <form action={addItemAction} className="mt-4 flex flex-col gap-4">
        <ItemFields key={like?.item.id ?? "new"} item={start} choices={choices} idPrefix="add" />
        <Button type="submit" size="md" className="self-start">
          Add row
        </Button>
      </form>
    </section>
  );

  if (deco) {
    const showHref = (value: Show) => {
      const next = new URLSearchParams(Object.entries({ q: query, category, location, show: value === "all" ? "" : value }).filter(([, entry]) => entry !== ""));
      return next.size === 0 ? "/admin/inventory" : `/admin/inventory?${next.toString()}`;
    };
    const showCounts: Record<Show, number> = {
      all: shelves.length,
      review: shelves.filter((item) => item.reasons.length > 0).length,
      out: shelves.filter((item) => item.qty === 0).length,
      removed: removed.length,
    };
    return (
      <AdminShell active="inventory">
        <div className="deco-page">
          <div className="min-w-0">
            <h1 className="sr-only">Inventory</h1>
            {params.notice && params.notice !== "added" && NOTICES[params.notice] ? (
              <p role="status" className="mb-3 font-semibold text-lime">
                {NOTICES[params.notice]}
              </p>
            ) : null}
            {params.error && params.form !== "add" && PROBLEMS[params.error] ? (
              <p role="alert" className="mb-3 font-semibold text-danger">
                {PROBLEMS[params.error]}
              </p>
            ) : null}
            <DecoTabs
              label="Inventory"
              current={show}
              tabs={(Object.keys(SHOWS) as Show[]).map((value) => ({ key: value, label: value === "all" ? "Inventory" : SHOWS[value], href: showHref(value), count: showCounts[value] }))}
            />
            <form id="deco-inventory-filters" method="get" action="/admin/inventory" aria-label="Filter inventory">
              {show !== "all" ? <input type="hidden" name="show" value={show} /> : null}
            </form>
            <DecoSheet label="Inventory table">
              <table className="deco-table min-w-[54rem]">
                <caption className="sr-only">Our own shelves, by box</caption>
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col">Brand</th>
                    <th scope="col">Color</th>
                    <th scope="col">Size</th>
                    <th scope="col">Location</th>
                    <th scope="col">Condition</th>
                    <th scope="col">Notes / needs review</th>
                    <th scope="col">Current inventory</th>
                  </tr>
                  <tr className="deco-filter-row">
                    <th colSpan={2}>
                      <label>
                        <span className="sr-only">Search</span>
                        <input name="q" form="deco-inventory-filters" defaultValue={query} placeholder="ST350 black, heavy blend, stain…" autoComplete="off" className="deco-input" />
                      </label>
                    </th>
                    <th colSpan={2}>
                      <label>
                        <span className="sr-only">Category</span>
                        <select name="category" form="deco-inventory-filters" defaultValue={category} className="deco-input">
                          <option value="">All categories</option>
                          {choices.categories.map((value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ))}
                        </select>
                      </label>
                    </th>
                    <th>
                      <label>
                        <span className="sr-only">Box</span>
                        <select name="location" form="deco-inventory-filters" defaultValue={location} className="deco-input">
                          <option value="">All boxes</option>
                          {[...choices.locations]
                            .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
                            .map((value) => (
                              <option key={value} value={value}>
                                {value}
                              </option>
                            ))}
                          <option value="none">No box</option>
                        </select>
                      </label>
                    </th>
                    <th colSpan={2} />
                    <th>
                      <button type="submit" form="deco-inventory-filters" className="deco-button w-full justify-center">
                        Search
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {shown.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center">
                        {pool.length === 0 && show !== "removed" ? "Nothing counted yet. Add the first row." : "Nothing matches."}
                      </td>
                    </tr>
                  ) : (
                    groups.flatMap((group) =>
                      group.items.map((item) => (
                        <tr key={item.id} id={`item-${item.id}`} className="scroll-mt-20 align-top">
                          <td>
                            <Link href={`/admin/inventory/${item.id}`} className="deco-link font-medium">
                              {item.category}
                            </Link>
                            <div className="text-sm">
                              <StyleLine item={item} />
                            </div>
                          </td>
                          <td>{item.brand ?? <span className="text-slate">No tag</span>}</td>
                          <td>{item.color}</td>
                          <td className="whitespace-nowrap">{item.size}</td>
                          <td>{group.location ?? <span className="text-slate">No box</span>}</td>
                          <td>{CONDITION_LABELS[item.condition]}</td>
                          <td className="text-sm">
                            {item.notes ? <p>{item.notes}</p> : null}
                            {item.useFor ? <p className="text-slate">Use for: {item.useFor}</p> : null}
                            <ReviewTags item={item} />
                          </td>
                          <td>
                            {show === "removed" ? <span className="tabular-nums">{item.qty}</span> : <CountForm item={item} back={back} />}
                            {item.id === savedId ? <p className="mt-1 text-xs font-semibold text-lime">Saved</p> : null}
                            {item.qty === 0 && show !== "removed" ? <p className="mt-1 text-xs font-semibold text-notice">Ran out</p> : null}
                          </td>
                        </tr>
                      )),
                    )
                  )}
                </tbody>
              </table>
              <DecoFooter shown={shown.length} total={pool.length} noun="rows">
                {pieces(shown.reduce((sum, item) => sum + item.qty, 0))} shown.
                {filtered ? (
                  <Link href="/admin/inventory" className="deco-link ml-2">
                    Clear filters
                  </Link>
                ) : null}
              </DecoFooter>
            </DecoSheet>
            {addSection}
          </div>
          <div className="deco-side-col flex flex-col gap-4">
            <DecoActions title="Inventory actions">
              <ul>
                <li>
                  <a href="#add">Add a row</a>
                </li>
                <li>
                  <Link href="/admin/inventory/import">Import count sheets (CSV)</Link>
                </li>
                <li>
                  <Link href="/admin/blanks">S&amp;S warehouse stock (Blanks)</Link>
                </li>
              </ul>
            </DecoActions>
            <DecoActions title="Totals">
              <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 px-3.5 py-2 text-sm">
                <dt>Pieces on the shelves</dt>
                <dd className="text-right font-semibold tabular-nums">{totals.pieces}</dd>
                <dt>Rows</dt>
                <dd className="text-right font-semibold tabular-nums">{totals.rows}</dd>
                <dt>Boxes and places</dt>
                <dd className="text-right font-semibold tabular-nums">{totals.places}</dd>
                <dt>Need review</dt>
                <dd className="text-right font-semibold tabular-nums">{totals.toReview}</dd>
              </dl>
            </DecoActions>
          </div>
        </div>
      </AdminShell>
    );
  }

  return (
    <AdminShell active="inventory">
      <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
        <h1 className="display-type text-title">Inventory</h1>
        <p className="mt-2 max-w-3xl text-slate">
          What&apos;s on our own shelves, counted by hand: one row per style, color and size, in its box. Supplier stock is separate:{" "}
          <Link href="/admin/blanks" className="font-semibold text-lime hover:underline">
            Blanks
          </Link>{" "}
          shows what S&amp;S has in its warehouses, and none of it is counted here.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <a href="#add" className={`${buttonVariants({ size: "md", variant: "outline" })} md:hidden`}>
            Add a row
          </a>
          <Link href="/admin/inventory/import" className={buttonVariants({ size: "md", variant: "outline" })}>
            Import count sheets (CSV)
          </Link>
        </div>

        {params.notice && params.notice !== "added" && NOTICES[params.notice] ? (
          <p role="status" className="mt-4 font-semibold text-lime">
            {NOTICES[params.notice]}
          </p>
        ) : null}
        {params.error && params.form !== "add" && PROBLEMS[params.error] ? (
          <p role="alert" className="mt-4 font-semibold text-danger">
            {PROBLEMS[params.error]}
          </p>
        ) : null}

        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Pieces on the shelves", totals.pieces],
            ["Rows", totals.rows],
            ["Boxes and places", totals.places],
            ["Need review", totals.toReview],
          ].map(([label, value]) => (
            <div key={label} className="rounded-2xl border border-line bg-charcoal p-4">
              <dt className="text-sm text-slate">{label}</dt>
              <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>

        <form method="get" className="mt-6 grid grid-cols-2 items-end gap-3 rounded-2xl border border-line bg-charcoal p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
          <label className={`${labelClass} col-span-2 sm:col-span-1`}>
            Search
            <Input name="q" defaultValue={query} placeholder="ST350 black, heavy blend, stain…" autoComplete="off" className={fieldClass} />
          </label>
          <label className={labelClass}>
            Category
            <select name="category" defaultValue={category} className={selectClass}>
              <option value="">All</option>
              {choices.categories.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            Box
            <select name="location" defaultValue={location} className={selectClass}>
              <option value="">All</option>
              {[...choices.locations]
                .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))
                .map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              <option value="none">No box</option>
            </select>
          </label>
          <label className={`${labelClass} col-span-2 sm:col-span-1`}>
            Show
            <select name="show" defaultValue={show} className={selectClass}>
              {Object.entries(SHOWS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <div className="col-span-2 flex gap-2 sm:col-span-1">
            <Button type="submit" size="md" className="h-11">
              Filter
            </Button>
            {filtered ? (
              <Link href="/admin/inventory" className={`${buttonVariants({ size: "md", variant: "outline" })} h-11`}>
                Clear
              </Link>
            ) : null}
          </div>
        </form>

        <p className="mt-4 text-sm text-slate">
          {shown.length} {shown.length === 1 ? "row" : "rows"}, {pieces(shown.reduce((sum, item) => sum + item.qty, 0))} shown.
        </p>

        {groups.length === 0 ? (
          <p className="mt-4 rounded-2xl border border-line bg-charcoal px-6 py-10 text-slate">
            {pool.length === 0 && show !== "removed" ? "Nothing counted yet. Add the first row below." : "Nothing matches."}
          </p>
        ) : (
          groups.map((group) => (
            <section
              key={group.location ?? "none"}
              aria-label={group.location ?? "No box"}
              className="mt-5 rounded-2xl border border-line bg-charcoal md:overflow-x-auto"
            >
              <h2 className="flex items-baseline justify-between gap-3 border-b border-line px-5 py-3.5">
                <span className="font-semibold">{group.location ?? "No box yet"}</span>
                <span className="text-sm text-slate">{pieces(group.items.reduce((sum, item) => sum + item.qty, 0))}</span>
              </h2>
              <ul className="divide-y divide-line md:hidden">
                {group.items.map((item) => (
                  <li key={item.id} id={`item-${item.id}`} className="scroll-mt-20 px-4 py-4 text-sm">
                    <Link href={`/admin/inventory/${item.id}`} className="-my-1 block py-1 text-base font-semibold hover:text-lime">
                      {item.category} · {item.color} · {item.size}
                    </Link>
                    <p>
                      {item.brand ?? <span className="text-slate">No tag</span>} · {CONDITION_LABELS[item.condition]}
                    </p>
                    <StyleLine item={item} />
                    {item.notes ? <p className="mt-1">{item.notes}</p> : null}
                    {item.useFor ? <p className="text-slate">Use for: {item.useFor}</p> : null}
                    <ReviewTags item={item} />
                    <div className="mt-3 flex items-center justify-between gap-3">
                      {show === "removed" ? <p className="tabular-nums">Count: {item.qty}</p> : <CountForm item={item} back={back} />}
                      {item.id === savedId ? (
                        <p className="text-xs font-semibold text-lime">Saved</p>
                      ) : item.qty === 0 && show !== "removed" ? (
                        <p className="text-xs font-semibold text-notice">Ran out</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
              <table className="hidden w-full min-w-[42rem] text-sm md:table">
                <thead>
                  <tr className="border-b border-line text-left text-xs font-semibold tracking-wider text-slate uppercase">
                    <th className="px-5 py-2.5 font-semibold">Item</th>
                    <th className="px-3 py-2.5 font-semibold">Brand</th>
                    <th className="px-3 py-2.5 font-semibold">Color</th>
                    <th className="px-3 py-2.5 font-semibold">Size</th>
                    <th className="px-3 py-2.5 font-semibold">Qty</th>
                    <th className="px-3 py-2.5 font-semibold">Condition</th>
                    <th className="px-3 py-2.5 pr-5 font-semibold">Notes / needs review</th>
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((item) => (
                    <tr key={item.id} className="border-b border-line align-top last:border-b-0">
                      <td className="px-5 py-3">
                        <Link href={`/admin/inventory/${item.id}`} className="font-semibold hover:text-lime hover:underline">
                          {item.category}
                        </Link>
                        <StyleLine item={item} />
                      </td>
                      <td className="px-3 py-3">{item.brand ?? <span className="text-slate">No tag</span>}</td>
                      <td className="px-3 py-3">{item.color}</td>
                      <td className="px-3 py-3 whitespace-nowrap">{item.size}</td>
                      <td className="px-3 py-3">
                        {show === "removed" ? <span className="tabular-nums">{item.qty}</span> : <CountForm item={item} back={back} />}
                        {item.id === savedId ? <p className="mt-1 text-xs font-semibold text-lime">Saved</p> : null}
                        {item.qty === 0 && show !== "removed" ? <p className="mt-1 text-xs font-semibold text-notice">Ran out</p> : null}
                      </td>
                      <td className="px-3 py-3">{CONDITION_LABELS[item.condition]}</td>
                      <td className="px-3 py-3 pr-5">
                        {item.notes ? <p>{item.notes}</p> : null}
                        {item.useFor ? <p className="text-slate">Use for: {item.useFor}</p> : null}
                        <ReviewTags item={item} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ))
        )}

        {addSection}
      </div>
    </AdminShell>
  );
}
