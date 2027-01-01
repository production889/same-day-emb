"use client";

import { useEffect, useRef, useState } from "react";
import { CirclePlus, Plus, Trash2, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { blankLine } from "@/domain/blanks";
import { formatCents, parseDollars, salesTaxCents, type InvoiceItem } from "@/domain/invoice";

import { ShirtColorPicker } from "./shirt-color-picker";

import { flyButtonClass, flyCardClass } from "./fly";

const fieldClass = "h-11 rounded-lg border-line-strong bg-raised px-3.5 text-base text-foreground";
const MAX_ROWS = 40;
const SIZE_SUGGESTIONS = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "Youth", "OSFA"];

export interface LineRow {
  key: number;
  description: string;
  style: string;
  size: string;
  threadColor: string;
  quantity: string;
  price: string;
  fromEmail: boolean;
  customerSupplied: boolean;
  /** One of the basic shirt colors, or "" when none was picked. */
  shirtColor: string;
  /** A photo of the blank, when the line came from S&S. Shown here only. */
  image: string | null;
}

type TextField = "description" | "style" | "size" | "threadColor" | "quantity" | "price";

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

/** What a line comes to, from what staff typed. Null when the price is blank or not a plain amount. */
function rowCents(row: LineRow): number | null {
  const unit = row.price.trim() === "" ? null : parseDollars(row.price);
  const quantity = /^\d{1,6}$/.test(row.quantity.trim()) ? Number(row.quantity.trim()) : 0;
  return unit === null ? null : unit * quantity;
}

/** A typed amount in cents: zero when blank, null when it isn't a plain amount. */
const amountCents = (text: string): number | null => (text.trim() === "" ? 0 : parseDollars(text));

interface Extras {
  setupFee: string;
  shipping: string;
  discount: string;
  chargeTax: boolean;
}

const blankRow = (key: number): LineRow => ({ key, description: "", style: "", size: "", threadColor: "", quantity: "1", price: "", fromEmail: false, customerSupplied: false, shirtColor: "", image: null });

/**
 * The editable Items card and the Discount / Tax / Total card of a draft invoice, plus a picker that adds a
 * blank from S&S. A picked blank fills the description, style and quantity; the price is always left for
 * staff to type. Sales tax is worked out at the shop's rate on the items and setup fee, less any discount;
 * the server works it out again when the draft is saved.
 */
export function LineItems({
  initial,
  extras,
  ssOn,
  taxRate,
}: {
  initial: Omit<LineRow, "key" | "image">[];
  extras: Extras;
  ssOn: boolean;
  taxRate: number;
}) {
  const nextKey = useRef(initial.length);
  const [rows, setRows] = useState<LineRow[]>(() => initial.map((row, index) => ({ ...row, key: index, image: null })));
  const [amounts, setAmounts] = useState<Extras>(extras);
  const [picking, setPicking] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [adding, setAdding] = useState<LineRow>(() => blankRow(-1));

  const update = (key: number, field: TextField, value: string) => setRows((current) => current.map((row) => (row.key === key ? { ...row, [field]: value } : row)));
  const setColor = (key: number, color: string) => setRows((current) => current.map((row) => (row.key === key ? { ...row, shirtColor: color } : row)));
  const toggleSupplied = (key: number) => setRows((current) => current.map((row) => (row.key === key ? { ...row, customerSupplied: !row.customerSupplied } : row)));
  const remove = (key: number) => setRows((current) => current.filter((row) => row.key !== key));

  const openAdd = () => {
    setAdding(blankRow(-1));
    dialog.current?.showModal();
  };
  const confirmAdd = () => {
    if (adding.description.trim() === "") return;
    setRows((current) => (current.length >= MAX_ROWS ? current : [...current, { ...adding, key: nextKey.current++ }]));
    dialog.current?.close();
  };

  const addBlank = (line: { description: string; style: string; quantity: number }, image: string | null) =>
    setRows((current) => {
      const filled = { description: line.description, style: line.style, quantity: String(line.quantity), price: "", fromEmail: false, customerSupplied: false, shirtColor: "", image };
      const empty = current.findIndex(isEmpty);
      if (empty >= 0) return current.map((row, index) => (index === empty ? { ...row, ...filled } : row));
      return current.length >= MAX_ROWS ? current : [...current, { ...blankRow(nextKey.current++), ...filled }];
    });

  const set = (field: "setupFee" | "shipping" | "discount", value: string) => setAmounts((current) => ({ ...current, [field]: value }));

  const used = rows.filter((row) => !isEmpty(row));
  const lines = used.map(rowCents);
  const subtotal = lines.some((line) => line === null) ? null : lines.reduce<number>((sum, line) => sum + (line ?? 0), 0);
  // The whole order's pieces, as they will print on the invoice.
  const pieces = used.reduce((sum, row) => sum + (/^\d{1,6}$/.test(row.quantity.trim()) ? Number(row.quantity.trim()) : 0), 0);
  const setup = amountCents(amounts.setupFee);
  const shipping = amountCents(amounts.shipping);
  const discount = amountCents(amounts.discount);
  const taxItems: InvoiceItem[] | null =
    subtotal === null || setup === null || discount === null
      ? null
      : [
          { kind: "item", description: "", style: null, quantity: 1, unitCents: subtotal, priceSource: null, fromEmail: false },
          { kind: "setup", description: "", style: null, quantity: 1, unitCents: setup, priceSource: null, fromEmail: false },
          { kind: "discount", description: "", style: null, quantity: 1, unitCents: discount, priceSource: null, fromEmail: false },
        ];
  const tax = !amounts.chargeTax ? 0 : taxItems === null ? null : salesTaxCents(taxItems, taxRate);
  const parts = [subtotal, setup, shipping, discount, tax];
  const total = parts.some((part) => part === null) ? null : (subtotal ?? 0) + (setup ?? 0) + (shipping ?? 0) - (discount ?? 0) + (tax ?? 0);
  const ratePercent = Number((taxRate * 100).toFixed(3));

  return (
    <>
      <section id="items" aria-labelledby="items-heading" className={`${flyCardClass} scroll-mt-6`}>
        <h2 id="items-heading" className="text-slate">
          Items
        </h2>
        <ul className="mt-2 flex flex-col">
          {rows.map((row, index) => {
            const line = rowCents(row);
            return (
              <li key={row.key} className="@container border-b border-line py-3">
                <input type="hidden" name={`from_${index}`} value={row.fromEmail ? "email" : "staff"} />
                <input type="hidden" name={`csi_${index}`} value={row.customerSupplied ? "yes" : "no"} />
                <div className="grid grid-cols-2 gap-x-3 gap-y-2 @4xl:grid-cols-[2.75rem_1.6fr_1fr_6rem_8rem_4.5rem_6.5rem_6rem_2.25rem] @4xl:items-center">
                  {/* eslint-disable-next-line @next/next/no-img-element -- served by this site; next/image sets an inline style the CSP blocks */}
                  {row.image ? <img src={row.image} alt="" className="size-11 rounded-md bg-white object-contain @max-4xl:hidden" /> : <span className="@max-4xl:hidden" />}
                  <Input
                    name={`desc_${index}`}
                    aria-label={`Item ${index + 1} description`}
                    placeholder="Description"
                    maxLength={120}
                    value={row.description}
                    onChange={(event) => update(row.key, "description", event.target.value)}
                    autoComplete="off"
                    className={`${fieldClass} col-span-2 @4xl:col-span-1`}
                  />
                  <Input
                    id={`field-style_${index}`}
                    name={`style_${index}`}
                    aria-label={`Item ${index + 1} style`}
                    maxLength={80}
                    value={row.style}
                    onChange={(event) => update(row.key, "style", event.target.value)}
                    placeholder={row.fromEmail && !row.style ? "Style not confirmed" : "Style"}
                    autoComplete="off"
                    className={`${fieldClass} col-span-2 @4xl:col-span-1`}
                  />
                  <Input
                    name={`size_${index}`}
                    aria-label={`Item ${index + 1} size`}
                    list="invoice-sizes"
                    maxLength={60}
                    value={row.size}
                    onChange={(event) => update(row.key, "size", event.target.value)}
                    placeholder="Size"
                    autoComplete="off"
                    className={fieldClass}
                  />
                  <Input
                    name={`thread_${index}`}
                    aria-label={`Item ${index + 1} thread color`}
                    maxLength={60}
                    value={row.threadColor}
                    onChange={(event) => update(row.key, "threadColor", event.target.value)}
                    placeholder="Thread color"
                    autoComplete="off"
                    className={fieldClass}
                  />
                  <div className="col-span-2 flex gap-2 @4xl:col-span-1 @4xl:contents">
                    <Input id={`field-qty_${index}`} name={`qty_${index}`} aria-label={`Item ${index + 1} quantity`} placeholder="Qty" inputMode="numeric" maxLength={6} value={row.quantity} onChange={(event) => update(row.key, "quantity", event.target.value)} autoComplete="off" className={`${fieldClass} w-20 @4xl:w-full`} />
                    <Input
                      id={`field-price_${index}`}
                      name={`price_${index}`}
                      aria-label={`Item ${index + 1} price each`}
                      inputMode="decimal"
                      maxLength={12}
                      value={row.price}
                      onChange={(event) => update(row.key, "price", event.target.value)}
                      placeholder={row.description && row.price === "" ? "Price not set" : "Price each"}
                      autoComplete="off"
                      className={`${fieldClass} min-w-0 flex-1`}
                    />
                    <span className="flex flex-1 items-center justify-end font-semibold tabular-nums @4xl:flex-none">{line === null ? <span className="text-sm font-normal text-slate">—</span> : formatCents(line)}</span>
                    <button type="button" onClick={() => remove(row.key)} aria-label={`Remove item ${index + 1}`} className="flex size-9 shrink-0 items-center justify-center self-center rounded-full text-slate hover:bg-raised hover:text-danger">
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                <ShirtColorPicker id={`shirt-color-${row.key}`} name={`color_${index}`} label={`Item ${index + 1} shirt color`} value={row.shirtColor} onChange={(color) => setColor(row.key, color)} />
                <button
                  type="button"
                  onClick={() => toggleSupplied(row.key)}
                  aria-pressed={row.customerSupplied}
                  className={`inline-flex h-8 items-center rounded-full border px-3 text-sm font-semibold ${row.customerSupplied ? "border-lime bg-lime/15 text-lime" : "border-line-strong text-slate hover:text-foreground"}`}
                >
                  {row.customerSupplied ? "✓ Customer supplied item" : "Customer supplied item"}
                </button>
                </div>
              </li>
            );
          })}
        </ul>
        <datalist id="invoice-sizes">
          {SIZE_SUGGESTIONS.map((size) => (
            <option key={size} value={size} />
          ))}
        </datalist>
        <div className="flex items-center justify-between border-b border-line py-3">
          <span className="font-medium">Total pieces</span>
          <span className="font-semibold tabular-nums">{pieces}</span>
        </div>
        <div className="flex items-center justify-between py-3">
          <span className="font-medium">Subtotal</span>
          <span className="font-semibold tabular-nums">{subtotal === null ? <span className="text-sm text-notice">A price is missing</span> : formatCents(subtotal)}</span>
        </div>
        {rows.length < MAX_ROWS ? (
          <button type="button" onClick={openAdd} className={flyButtonClass}>
            <CirclePlus className="size-5" aria-hidden />
            Add item
          </button>
        ) : null}
        {ssOn ? (
          <div className="mt-3">
            <button type="button" onClick={() => setPicking((open) => !open)} aria-expanded={picking} className="text-sm font-semibold text-lime hover:underline">
              {picking ? "Hide the S&S lookup" : "Add a blank from S&S"}
            </button>
            {picking ? (
              <div className="mt-3">
                <BlankPicker onAdd={addBlank} />
              </div>
            ) : null}
          </div>
        ) : null}
        <p className="mt-3 text-sm text-slate">Leave a price blank if it isn&apos;t confirmed yet. A price is never filled in for you.</p>

        <dialog
          ref={dialog}
          aria-labelledby="add-item-heading"
          className="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-2xl bg-charcoal p-0 text-foreground shadow-xl backdrop:bg-black/40"
        >
          <div className="flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between gap-3">
              <h3 id="add-item-heading" className="text-lg font-semibold">
                Add item
              </h3>
              <button type="button" onClick={() => dialog.current?.close()} aria-label="Close" className="flex size-9 items-center justify-center rounded-full text-slate hover:bg-raised">
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setAdding((current) => ({ ...current, customerSupplied: !current.customerSupplied }))}
              aria-pressed={adding.customerSupplied}
              className={`flex h-12 items-center justify-center rounded-xl border-2 px-4 font-semibold ${adding.customerSupplied ? "border-lime bg-lime/15 text-lime" : "border-line-strong text-foreground hover:border-lime"}`}
            >
              {adding.customerSupplied ? "✓ Customer supplied item" : "Customer supplied item"}
            </button>
            <div className="grid gap-3 sm:grid-cols-2">
              <DialogField label="Description" value={adding.description} onChange={(value) => setAdding((current) => ({ ...current, description: value }))} maxLength={120} wide />
              <DialogField label="Style" value={adding.style} onChange={(value) => setAdding((current) => ({ ...current, style: value }))} maxLength={80} />
              <DialogField label="Size" value={adding.size} onChange={(value) => setAdding((current) => ({ ...current, size: value }))} maxLength={60} list="invoice-sizes" />
              <DialogField label="Thread color" value={adding.threadColor} onChange={(value) => setAdding((current) => ({ ...current, threadColor: value }))} maxLength={60} />
              <DialogField label="Quantity" value={adding.quantity} onChange={(value) => setAdding((current) => ({ ...current, quantity: value }))} maxLength={6} inputMode="numeric" />
              <DialogField label="Price each" value={adding.price} onChange={(value) => setAdding((current) => ({ ...current, price: value }))} maxLength={12} inputMode="decimal" />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" size="md" onClick={confirmAdd} disabled={adding.description.trim() === ""}>
                Add to invoice
              </Button>
              <p className="text-sm text-slate">Nothing is saved until you save the draft.</p>
            </div>
          </div>
        </dialog>
      </section>

      <section id="total" aria-label="Discount, tax and total" className={`${flyCardClass} scroll-mt-6`}>
        <AmountRow label="Setup fee" name="setupFee" value={amounts.setupFee} onChange={(value) => set("setupFee", value)} cents={setup} />
        <AmountRow label="Shipping" name="shipping" value={amounts.shipping} onChange={(value) => set("shipping", value)} cents={shipping} />
        <AmountRow label="Discount" name="discount" value={amounts.discount} onChange={(value) => set("discount", value)} cents={discount} minus />
        <div className="flex flex-wrap items-center justify-between gap-3 py-2">
          <label className="flex items-center gap-2 font-medium text-lime">
            <input id="field-chargeTax" type="checkbox" name="chargeTax" value="yes" checked={amounts.chargeTax} onChange={(event) => setAmounts((current) => ({ ...current, chargeTax: event.target.checked }))} className="size-5" />
            <span>Sales tax ({ratePercent}%)</span>
          </label>
          <span className="text-slate tabular-nums">{tax === null ? "—" : formatCents(tax)}</span>
        </div>
        <p className="text-sm text-slate">On the items and setup fee, less any discount. Shipping is not taxed. Untick for a tax-exempt customer.</p>
        <div className="mt-2 flex items-center justify-between border-t border-line pt-3">
          <span className="font-medium">Total</span>
          <span className="text-lg font-semibold tabular-nums">{total === null ? <span className="text-sm text-notice">Not known yet</span> : formatCents(total)}</span>
        </div>
      </section>
    </>
  );
}

function DialogField({
  label,
  value,
  onChange,
  maxLength,
  inputMode,
  list,
  wide = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  inputMode?: "numeric" | "decimal";
  list?: string;
  wide?: boolean;
}) {
  return (
    <label className={`flex flex-col gap-1.5 text-sm text-slate ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      <Input value={value} onChange={(event) => onChange(event.target.value)} maxLength={maxLength} inputMode={inputMode} list={list} autoComplete="off" className={fieldClass} />
    </label>
  );
}

/** A "+ Discount" style row: shows the amount, and an input once opened or when an amount is saved. */
function AmountRow({ label, name, value, onChange, cents, minus = false }: { label: string; name: string; value: string; onChange: (value: string) => void; cents: number | null; minus?: boolean }) {
  const [open, setOpen] = useState(value.trim() !== "");
  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <button type="button" onClick={() => setOpen(true)} disabled={open} className="flex items-center gap-2 font-medium text-lime disabled:cursor-default">
        <span className="flex size-6 items-center justify-center rounded-full bg-lime text-white" aria-hidden>
          <Plus className="size-4" strokeWidth={3} />
        </span>
        {label}
      </button>
      {open ? (
        <Input name={name} aria-label={`${label} amount`} placeholder="0.00" inputMode="decimal" maxLength={12} value={value} onChange={(event) => onChange(event.target.value)} autoComplete="off" autoFocus={value === ""} className={`${fieldClass} w-32 text-right`} />
      ) : (
        <>
          <input type="hidden" name={name} value="" />
          <span className="text-slate tabular-nums">{cents === null ? "—" : `${minus && cents > 0 ? "−" : ""}${formatCents(cents)}`}</span>
        </>
      )}
    </div>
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
