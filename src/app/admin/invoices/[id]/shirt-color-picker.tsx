"use client";

import { Check } from "lucide-react";

import { SHIRT_COLORS, type ShirtColor } from "@/domain/invoice";

/** A swatch class per color. Classes, not inline styles: the site's CSP allows no style attributes. */
const SWATCHES: Record<ShirtColor, string> = {
  White: "bg-white",
  Black: "bg-black",
  Gray: "bg-gray-400",
  Red: "bg-red-600",
  Blue: "bg-blue-600",
  Navy: "bg-blue-950",
  Yellow: "bg-yellow-400",
  Green: "bg-green-600",
  Orange: "bg-orange-500",
  Purple: "bg-purple-600",
};

/**
 * The small Shirt color button on an invoice line. It opens a row of basic color swatches; the pick is
 * posted as `name` and printed on the invoice. "No color" clears it.
 */
export function ShirtColorPicker({ id, name, label, value, onChange }: { id: string; name: string; label: string; value: string; onChange: (color: string) => void }) {
  const choose = (color: string) => {
    onChange(color);
    document.getElementById(id)?.hidePopover();
  };
  const chosen = (SHIRT_COLORS as readonly string[]).includes(value) ? (value as ShirtColor) : null;
  return (
    <>
      <input type="hidden" name={name} value={chosen ?? ""} />
      <button
        type="button"
        popoverTarget={id}
        aria-label={`${label}: ${chosen ?? "not chosen"}`}
        className={`inline-flex h-8 items-center gap-2 rounded-full border px-3 text-sm font-semibold ${chosen ? "border-lime text-foreground" : "border-line-strong text-slate hover:text-foreground"}`}
      >
        <span className={`size-4 rounded-full border border-line-strong ${chosen ? SWATCHES[chosen] : "bg-transparent"}`} aria-hidden />
        {chosen ? `${chosen} shirt` : "Shirt color"}
      </button>
      <div id={id} popover="auto" aria-label={label} className="m-auto w-72 rounded-2xl bg-charcoal p-4 text-foreground shadow-2xl backdrop:bg-black/30">
        <p className="text-sm font-semibold">Shirt color</p>
        <div className="mt-3 grid grid-cols-5 gap-2">
          {SHIRT_COLORS.map((color) => (
            <button key={color} type="button" onClick={() => choose(color)} aria-pressed={chosen === color} className="flex flex-col items-center gap-1 rounded-lg p-1 text-[0.6875rem] hover:bg-raised">
              <span className={`flex size-8 items-center justify-center rounded-full border border-line-strong ${SWATCHES[color]}`}>
                {chosen === color ? <Check className={`size-4 ${color === "White" || color === "Yellow" ? "text-black" : "text-white"}`} aria-hidden /> : null}
              </span>
              {color}
            </button>
          ))}
        </div>
        {chosen ? (
          <button type="button" onClick={() => choose("")} className="mt-3 text-sm font-semibold text-slate hover:text-foreground hover:underline">
            No color
          </button>
        ) : null}
      </div>
    </>
  );
}
