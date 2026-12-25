"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { blankLine } from "@/domain/blanks";

const fieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const MAX_ROWS = 40;
/** Where the form is narrow (a phone, say) each line is a box with its fields stacked; with room, it is a row of the table. */
const columnsClass = "@lg:grid-cols-[2.75rem_1.7fr_1.3fr_4.5rem_6rem]";
const rowClass = `mt-2 grid grid-cols-2 gap-2 rounded-xl border border-line p-3 @lg:items-center @lg:rounded-none @lg:border-0 @lg:p-0 ${columnsClass}`;
const cellClass = "flex min-w-0 flex-col gap-1.5 text-sm text-slate";

export interface LineRow {
  key: number;
  description: string;
  style: string;
  quantity: string;
  price: string;
  fromEmail: boolean;
  /** A photo of the blank, when the line came from S&S. Shown here only. */
  image: string | null;
}

interface Style {
  styleID: number;
  brandName: string;
  styleName: string;
  title: string;
  image: string | null;
}

interface StyleDetail {
  style: Style;
  sizes: string[];
  colors: Array<{ name: string; image: string | null; swatch: string | null; totalQty: number; cells: Array<{ qty: number; costCents: number | null } | null> }>;
}

const FAILED = "S&S didn't answer. Try again in a minute.";
const ERRORS: Record<string, string> = {
  off: "S&S isn't connected.",
  "bad-login": "S&S didn't accept the account number and API key.",
  busy: "S&S asked us to slow down. Try again in a minute.",
  failed: "S&S didn't answer. Try again in a minute.",
  "not-found": "S&S doesn't have that style.",
  "sign-in": "You were signed out. Reload the page.",
};

const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
const isEmpty = (row: LineRow) => row.description.trim() === "" && row.quantity.trim() === "" && row.price.trim() === "";

/**
 * The editable line items of a draft invoice, plus a picker that adds a blank from S&S. A picked blank
 * fills the description, style and quantity. The price is always left for staff to type.
 */
export function LineItems({ initial, ssOn }: { initial: Omit<LineRow, "key" | "image">[]; ssOn: boolean }) {
  const nextKey = useRef(initial.length);
  const [rows, setRows] = useState<LineRow[]>(() => initial.map((row, index) => ({ ...row, key: index, image: null })));

  const update = (key: number, field: "description" | "style" | "quantity" | "price", value: string) =>
    setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));

  const addRow = () => setRows((current) => (current.length >= MAX_ROWS ? current : [...current, { key: nextKey.current++, description: "", style: "", quantity: "", price: "", fromEmail: false, image: null }]));

  const addBlank = (line: { description: string; style: string; quantity: number }, image: string | null) =>
    setRows((current) => {
      const filled = { description: line.description, style: line.style, quantity: String(line.quantity), price: "", fromEmail: false, image };
      const empty = current.findIndex(isEmpty);
      if (empty >= 0) return current.map((row, index) => (index === empty ? { ...row, ...filled } : row));
      return current.length >= MAX_ROWS ? current : [...current, { key: nextKey.current++, ...filled }];
    });

  return (
    <>
      {ssOn ? <BlankPicker onAdd={addBlank} /> : null}
      <div className="@container">
        <div className={`hidden gap-2 text-xs font-semibold tracking-wider text-slate uppercase @lg:grid ${columnsClass}`}>
          <span />
          <span>Description</span>
          <span>Style</span>
          <span>Qty</span>
          <span>Price each</span>
        </div>
        {rows.map((row, index) => (
          <div key={row.key} className={rowClass}>
            {/* eslint-disable-next-line @next/next/no-img-element -- served by this site; next/image sets an inline style the CSP blocks */}
            {row.image ? <img src={row.image} alt="" className="size-11 rounded-md bg-white object-contain @max-lg:col-span-2" /> : <span className="@max-lg:hidden" />}
            <input type="hidden" name={`from_${index}`} value={row.fromEmail ? "email" : "staff"} />
            <label className={`${cellClass} @max-lg:col-span-2`}>
              <span className="@lg:hidden">Description</span>
              <Input name={`desc_${index}`} aria-label={`Line ${index + 1} description`} maxLength={120} value={row.description} onChange={(event) => update(row.key, "description", event.target.value)} autoComplete="off" className={`${fieldClass} @lg:px-2.5`} />
            </label>
            <label className={`${cellClass} @max-lg:col-span-2`}>
              <span className="@lg:hidden">Style</span>
              <Input
                name={`style_${index}`}
                aria-label={`Line ${index + 1} style`}
                maxLength={80}
                value={row.style}
                onChange={(event) => update(row.key, "style", event.target.value)}
                placeholder={row.fromEmail && !row.style ? "Not confirmed" : ""}
                autoComplete="off"
                className={`${fieldClass} @lg:px-2.5`}
              />
            </label>
            <label className={cellClass}>
              <span className="@lg:hidden">Qty</span>
              <Input name={`qty_${index}`} aria-label={`Line ${index + 1} quantity`} inputMode="numeric" maxLength={6} value={row.quantity} onChange={(event) => update(row.key, "quantity", event.target.value)} autoComplete="off" className={`${fieldClass} @lg:px-2.5`} />
            </label>
            <label className={cellClass}>
              <span className="@lg:hidden">Price each</span>
              <Input
                name={`price_${index}`}
                aria-label={`Line ${index + 1} price each`}
                inputMode="decimal"
                maxLength={12}
                value={row.price}
                onChange={(event) => update(row.key, "price", event.target.value)}
                placeholder={row.image ? "Type price" : row.description && row.price === "" ? "Not set" : ""}
                autoComplete="off"
                className={`${fieldClass} @lg:px-2.5`}
              />
            </label>
          </div>
        ))}
      </div>
      {rows.length < MAX_ROWS ? (
        <Button type="button" size="md" variant="outline" className="self-start" onClick={addRow}>
          Add a line
        </Button>
      ) : null}
    </>
  );
}

function BlankPicker({ onAdd }: { onAdd: (line: { description: string; style: string; quantity: number }, image: string | null) => void }) {
  const [query, setQuery] = useState("");
  const [styles, setStyles] = useState<Style[]>([]);
  const [detail, setDetail] = useState<StyleDetail | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [added, setAdded] = useState<string | null>(null);

  useEffect(() => {
    const typed = query.trim();
    if (typed.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const response = await fetch(`/admin/blanks/lookup?q=${encodeURIComponent(typed)}`, { signal: controller.signal });
        const body = (await response.json()) as { styles?: Style[]; error?: string };
        setError(body.error ? (ERRORS[body.error] ?? FAILED) : null);
        setStyles(body.styles ?? []);
      } catch {
        if (!controller.signal.aborted) setError(FAILED);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  async function openStyle(styleID: number) {
    setLoading(true);
    setAdded(null);
    try {
      const response = await fetch(`/admin/blanks/lookup?style=${styleID}`);
      const body = (await response.json()) as StyleDetail & { error?: string };
      if (body.error) {
        setError(ERRORS[body.error] ?? FAILED);
        return;
      }
      setError(null);
      setDetail(body);
      setColor(body.colors[0]?.name ?? null);
      setCounts({});
    } catch {
      setError(FAILED);
    } finally {
      setLoading(false);
    }
  }

  const picked = detail?.colors.find((entry) => entry.name === color) ?? null;
  const sizes = detail ? detail.sizes.map((size) => ({ size, qty: Number(counts[size] ?? "") || 0 })) : [];
  const total = sizes.reduce((sum, entry) => sum + entry.qty, 0);

  function add() {
    if (!detail || !picked || total === 0) return;
    const line = blankLine(detail.style, picked.name, sizes);
    onAdd(line, picked.image ?? detail.style.image);
    setAdded(`Added ${line.quantity} ${picked.name} ${detail.style.brandName} ${detail.style.styleName}. Type the price on the line.`);
    setCounts({});
  }

  return (
    <div className="rounded-xl border border-line p-4">
      <label className="flex flex-col gap-1.5 text-sm text-slate">
        Add a blank from S&amp;S
        <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Type a style, like 5000 or 18500" autoComplete="off" className={fieldClass} />
      </label>
      {loading ? <p className="mt-2 text-sm text-slate">Looking it up…</p> : null}
      {error ? (
        <p role="alert" className="mt-2 text-sm font-semibold text-notice">
          {error}
        </p>
      ) : null}
      {added ? (
        <p role="status" className="mt-2 text-sm font-semibold text-lime">
          {added}
        </p>
      ) : null}

      {detail === null && query.trim().length >= 2 && styles.length > 0 ? (
        <ul className="mt-3 grid max-h-96 gap-2 overflow-y-auto sm:grid-cols-2">
          {styles.map((style) => (
            <li key={style.styleID}>
              <button type="button" onClick={() => openStyle(style.styleID)} className="flex w-full items-center gap-3 rounded-lg border border-line p-2 text-left hover:border-lime">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {style.image ? <img src={style.image} alt="" className="size-14 shrink-0 rounded-md bg-white object-contain" /> : <span className="size-14 shrink-0 rounded-md bg-raised" />}
                <span className="min-w-0">
                  <span className="block font-semibold">
                    {style.brandName} {style.styleName}
                  </span>
                  <span className="block truncate text-sm text-slate">{style.title}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {detail === null && !loading && !error && query.trim().length >= 2 && styles.length === 0 ? <p className="mt-2 text-sm text-slate">Nothing at S&amp;S matches that.</p> : null}

      {detail ? (
        <div className="mt-4">
          <button type="button" onClick={() => setDetail(null)} className="text-sm font-semibold text-slate hover:text-lime">
            ← Back to styles
          </button>
          <div className="mt-3 flex flex-wrap gap-4">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {(picked?.image ?? detail.style.image) ? <img src={picked?.image ?? detail.style.image ?? ""} alt={`${color ?? ""} ${detail.style.brandName} ${detail.style.styleName}`} className="size-40 rounded-lg bg-white object-contain" /> : null}
            <div className="min-w-0 flex-[1_1_12rem]">
              <p className="text-lg font-semibold">
                {detail.style.brandName} {detail.style.styleName}
              </p>
              <p className="text-sm text-slate">{detail.style.title}</p>
              <label className="mt-3 flex flex-col gap-1.5 text-sm text-slate">
                Color
                <select
                  value={color ?? ""}
                  onChange={(event) => {
                    setColor(event.target.value);
                    setCounts({});
                  }}
                  className="h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-base text-foreground"
                >
                  {detail.colors.map((entry) => (
                    <option key={entry.name} value={entry.name}>
                      {entry.name} · {entry.totalQty.toLocaleString("en-US")} in stock
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          {picked ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[30rem] border-collapse text-sm">
                <thead>
                  <tr className="text-xs tracking-wider text-slate uppercase">
                    <th scope="row" className="py-1 pr-3 text-left font-semibold">
                      Size
                    </th>
                    {detail.sizes.map((size) => (
                      <th key={size} scope="col" className="px-1 py-1 font-semibold">
                        {size}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row" className="py-1 pr-3 text-left font-normal text-slate">
                      In stock
                    </th>
                    {picked.cells.map((cell, index) => (
                      <td key={detail.sizes[index]} className={`px-1 py-1 text-center ${cell === null ? "text-slate" : cell.qty === 0 ? "text-danger" : ""}`}>
                        {cell === null ? "–" : cell.qty.toLocaleString("en-US")}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row" className="py-1 pr-3 text-left font-normal text-slate">
                      Your cost
                    </th>
                    {picked.cells.map((cell, index) => (
                      <td key={detail.sizes[index]} className="px-1 py-1 text-center text-slate">
                        {cell?.costCents != null ? money(cell.costCents) : ""}
                      </td>
                    ))}
                  </tr>
                  <tr>
                    <th scope="row" className="py-1 pr-3 text-left font-normal text-slate">
                      Quantity
                    </th>
                    {detail.sizes.map((size, index) => (
                      <td key={size} className="px-1 py-1">
                        <input
                          aria-label={`${size} quantity`}
                          inputMode="numeric"
                          maxLength={5}
                          disabled={picked.cells[index] === null}
                          value={counts[size] ?? ""}
                          onChange={(event) => setCounts((current) => ({ ...current, [size]: event.target.value.replace(/\D/g, "") }))}
                          className="h-10 w-full min-w-12 rounded-md border border-line-strong bg-raised/60 text-center text-base text-foreground disabled:opacity-40"
                        />
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Button type="button" size="md" onClick={add} disabled={total === 0}>
              Add {total > 0 ? `${total} ` : ""}to invoice
            </Button>
            <p className="text-sm text-slate">Adds one line for this color with the sizes listed. You type the price.</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
