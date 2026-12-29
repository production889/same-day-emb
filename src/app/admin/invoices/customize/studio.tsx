"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Check, FileText, Image as ImageIcon, Palette, Pencil } from "lucide-react";

import { A4Sheet } from "@/components/invoice/a4-sheet";
import { InvoiceDocumentView, SHEET_SELECTOR, sheetColorVariables } from "@/components/invoice/invoice-document-view";
import type { InvoiceDocument } from "@/domain/invoice-document";
import { COLOR_PRESETS, FONT_SIZES, LINE_SPACINGS, LINE_SPACING_LABELS, LOGO_SIZES, LOGO_SIZE_LABELS, type InvoiceLook } from "@/domain/invoice-look";

import { saveInvoiceLogoAction, saveInvoiceLookAction } from "./actions";

export type Tab = "logo" | "color" | "info";

interface Props {
  document: InvoiceDocument;
  initial: InvoiceLook;
  logoUrl: string | null;
  invoiceId: string | null;
  tab: Tab;
}

const TABS: Array<{ id: Tab; label: string; Icon: typeof FileText }> = [
  { id: "logo", label: "Logo", Icon: ImageIcon },
  { id: "color", label: "Color", Icon: Palette },
  { id: "info", label: "Info", Icon: FileText },
];

const fieldClass = "h-11 w-full rounded-lg border border-line-strong bg-raised px-3 text-base text-foreground";
const segmentClass = "inline-flex h-9 min-w-9 items-center justify-center rounded-md px-2 text-sm font-semibold";
const segment = (on: boolean) => `${segmentClass} ${on ? "bg-lime text-white" : "text-slate hover:bg-raised"}`;

/**
 * The Customize screen, after Invoice Fly's: the invoice on top, changing as each setting is picked, and the
 * settings under it in tabs. Nothing is kept until Save.
 */
export function CustomizeStudio({ document, initial, logoUrl, invoiceId, tab: firstTab }: Props) {
  const [look, setLook] = useState(initial);
  const [tab, setTab] = useState<Tab>(firstTab);
  const preview = useRef<HTMLDivElement>(null);
  const changed = JSON.stringify(look) !== JSON.stringify(initial);
  const set = <K extends keyof InvoiceLook>(key: K, value: InvoiceLook[K]) => setLook((current) => ({ ...current, [key]: value }));

  // The color is any color, and the CSP allows no style attributes: set the sheet's variables from script.
  useLayoutEffect(() => {
    const sheet = preview.current?.querySelector<HTMLElement>(SHEET_SELECTOR);
    if (!sheet) return;
    for (const [name, value] of Object.entries(sheetColorVariables(look))) sheet.style.setProperty(name, value);
  }, [look]);

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] flex-col">
      <div ref={preview} className="flex-1 overflow-y-auto bg-[#eef0f4] px-3 py-5 sm:px-6">
        <div className="mx-auto w-full max-w-3xl">
          <A4Sheet largest={1}>
            <InvoiceDocumentView document={document} payUrl={null} look={look} logoUrl={logoUrl} />
          </A4Sheet>
        </div>
      </div>

      <div className="sticky bottom-0 border-t border-line bg-charcoal shadow-[0_-4px_16px_rgba(0,0,0,0.06)]">
        <form action={saveInvoiceLookAction} className="mx-auto w-full max-w-3xl px-4 pt-4">
          <input type="hidden" name="invoice" value={invoiceId ?? ""} />
          <input type="hidden" name="tab" value={tab} />
          <input type="hidden" name="color" value={look.color} />
          <input type="hidden" name="gradient" value={look.gradient ? "on" : "off"} />
          <input type="hidden" name="logoSize" value={look.logoSize} />
          <input type="hidden" name="fontSize" value={look.fontSize} />
          <input type="hidden" name="lineSpacing" value={look.lineSpacing} />

          {tab === "logo" ? <LogoPanel look={look} logoUrl={logoUrl} onSize={(size) => set("logoSize", size)} /> : null}

          {tab === "color" ? (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-2 rounded-lg bg-raised p-1" role="group" aria-label="Solid or gradient">
                <button type="button" aria-pressed={!look.gradient} onClick={() => set("gradient", false)} className={segment(!look.gradient)}>
                  Solid
                </button>
                <button type="button" aria-pressed={look.gradient} onClick={() => set("gradient", true)} className={segment(look.gradient)}>
                  Gradient
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                {COLOR_PRESETS.map((preset) => (
                  <ColorSwatch key={preset} color={preset} gradient={look.gradient} picked={look.color === preset} onPick={() => set("color", preset)} />
                ))}
                <label className="flex items-center gap-2 text-sm text-slate">
                  Your own
                  <input
                    type="color"
                    value={look.color}
                    onChange={(event) => set("color", event.target.value.toLowerCase())}
                    className="size-9 cursor-pointer rounded-full border border-line-strong bg-transparent"
                  />
                </label>
              </div>
            </div>
          ) : null}

          {tab === "info" ? (
            <div className="flex max-h-[45dvh] flex-col divide-y divide-line overflow-y-auto">
              <details className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
                  Business info
                  <span className="text-slate group-open:rotate-90">›</span>
                </summary>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <Text label="Name across the invoice" name="title" value={look.title} max={80} onChange={(value) => set("title", value)} />
                  <Text label="Business name" name="businessName" value={look.businessName} max={80} onChange={(value) => set("businessName", value)} />
                  <Text label="Phone" name="phone" value={look.phone} max={40} onChange={(value) => set("phone", value)} />
                  <Text label="Email" name="email" value={look.email} max={120} type="email" onChange={(value) => set("email", value)} />
                  <Text label="Address" name="address" value={look.address} max={200} onChange={(value) => set("address", value)} />
                  <Text label="Website" name="website" value={look.website} max={120} onChange={(value) => set("website", value)} />
                </div>
              </details>
              <details className="group py-3">
                <summary className="flex cursor-pointer list-none items-center justify-between [&::-webkit-details-marker]:hidden">
                  Terms and conditions
                  <span className="text-slate group-open:rotate-90">›</span>
                </summary>
                <label className="mt-3 flex flex-col gap-1.5 text-sm text-slate">
                  Printed at the end of every invoice
                  <textarea
                    name="terms"
                    value={look.terms}
                    maxLength={4000}
                    onChange={(event) => set("terms", event.target.value)}
                    className="min-h-40 w-full rounded-lg border border-line-strong bg-raised p-3 text-base text-foreground"
                  />
                </label>
              </details>
              <div className="flex items-center justify-between py-3">
                <span>Font size</span>
                <div className="flex gap-1" role="group" aria-label="Font size">
                  {FONT_SIZES.map((size) => (
                    <button key={size} type="button" aria-pressed={look.fontSize === size} onClick={() => set("fontSize", size)} className={segment(look.fontSize === size)}>
                      {size.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between py-3">
                <span>Line spacing</span>
                <div className="flex gap-1" role="group" aria-label="Line spacing">
                  {LINE_SPACINGS.map((spacing) => (
                    <button
                      key={spacing}
                      type="button"
                      aria-pressed={look.lineSpacing === spacing}
                      onClick={() => set("lineSpacing", spacing)}
                      className={segment(look.lineSpacing === spacing)}
                    >
                      {LINE_SPACING_LABELS[spacing]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : null}

          {tab !== "info" ? (
            // The text fields are only on the Info tab; carry them so saving another tab keeps them.
            <>
              {(["title", "businessName", "phone", "email", "address", "website", "terms"] as const).map((name) => (
                <input key={name} type="hidden" name={name} value={look[name]} />
              ))}
            </>
          ) : null}

          <div className="flex items-center justify-end gap-3 pt-3">
            {changed ? (
              <button type="button" onClick={() => setLook(initial)} className="h-10 rounded-full px-4 text-sm font-semibold text-slate hover:bg-raised">
                Undo changes
              </button>
            ) : null}
            <button type="submit" disabled={!changed} className="h-10 rounded-full bg-lime px-6 text-sm font-semibold text-white disabled:opacity-40">
              Save
            </button>
          </div>
        </form>
        {/* The logo uploads as soon as it is picked, in its own form: forms can't be nested in the look's form. */}
        <LogoForm invoiceId={invoiceId} />

        <nav aria-label="Customize" className="mx-auto grid w-full max-w-3xl grid-cols-3 px-4 pt-1 pb-2">
          {TABS.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              onClick={() => setTab(id)}
              className={`flex flex-col items-center gap-0.5 py-1.5 text-xs ${tab === id ? "text-lime" : "text-slate hover:text-foreground"}`}
            >
              <Icon className="size-5" aria-hidden />
              {label}
            </button>
          ))}
        </nav>
      </div>
    </div>
  );
}

function Text({ label, name, value, max, type = "text", onChange }: { label: string; name: string; value: string; max: number; type?: string; onChange: (value: string) => void }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm text-slate">
      {label}
      <input type={type} name={name} value={value} maxLength={max} onChange={(event) => onChange(event.target.value)} autoComplete="off" className={fieldClass} />
    </label>
  );
}

/** A round color button. The swatch is drawn in SVG, because the CSP allows no style attributes. */
function ColorSwatch({ color, gradient, picked, onPick }: { color: string; gradient: boolean; picked: boolean; onPick: () => void }) {
  const id = `swatch-${color.slice(1)}`;
  return (
    <button type="button" onClick={onPick} aria-label={`Color ${color}`} aria-pressed={picked} className="relative size-9 rounded-full ring-offset-2 aria-pressed:ring-2 aria-pressed:ring-lime">
      <svg viewBox="0 0 36 36" className="size-9" aria-hidden>
        <defs>
          <linearGradient id={id}>
            <stop offset="0" stopColor={color} />
            <stop offset="1" stopColor={gradient ? `${color}99` : color} />
          </linearGradient>
        </defs>
        <circle cx="18" cy="18" r="17" fill={`url(#${id})`} stroke="#00000022" />
      </svg>
      {picked ? <Check className="absolute inset-0 m-auto size-4 text-white mix-blend-difference" aria-hidden /> : null}
    </button>
  );
}

function LogoPanel({ look, logoUrl, onSize }: { look: InvoiceLook; logoUrl: string | null; onSize: (size: InvoiceLook["logoSize"]) => void }) {
  return (
    <div className="grid grid-cols-2 gap-4">
      <div className="flex flex-col items-center gap-2">
        <p className="text-sm font-semibold">Logo</p>
        <label className="relative flex size-24 cursor-pointer items-center justify-center rounded-lg border border-line-strong bg-white p-2">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- next/image sets an inline style, which the CSP blocks.
            <img src={logoUrl} alt="Your logo" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-center text-xs text-slate">Add a logo</span>
          )}
          <span className="absolute right-1 bottom-1 flex size-6 items-center justify-center rounded-md bg-lime text-white">
            <Pencil className="size-3.5" aria-hidden />
          </span>
          <input
            type="file"
            name="logo"
            form="logo-form"
            accept="image/png,image/jpeg"
            className="sr-only"
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
            aria-label="Upload a logo"
          />
        </label>
        <p className="text-center text-xs text-slate">PNG or JPEG, up to 1 MB.</p>
        {logoUrl ? (
          <button type="submit" form="logo-form" name="remove" value="yes" className="text-xs font-semibold text-danger hover:underline">
            Remove logo
          </button>
        ) : null}
      </div>
      <div className="flex flex-col items-center gap-1">
        <p className="text-sm font-semibold">Size</p>
        {[...LOGO_SIZES].reverse().map((size) => (
          <button
            key={size}
            type="button"
            aria-pressed={look.logoSize === size}
            onClick={() => onSize(size)}
            className={`flex items-center gap-1.5 py-0.5 text-sm ${look.logoSize === size ? "font-semibold text-lime" : "text-slate hover:text-foreground"}`}
          >
            {look.logoSize === size ? <Check className="size-4" aria-hidden /> : <span className="size-4" />}
            {LOGO_SIZE_LABELS[size]}
          </button>
        ))}
      </div>
    </div>
  );
}

function LogoForm({ invoiceId }: { invoiceId: string | null }) {
  return (
    <form id="logo-form" action={saveInvoiceLogoAction} className="hidden">
      <input type="hidden" name="invoice" value={invoiceId ?? ""} />
      <input type="hidden" name="tab" value="logo" />
    </form>
  );
}
