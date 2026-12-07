"use client";

import { useState } from "react";

import { Input } from "@/components/ui/input";
import { priceBreakdown } from "@/domain/quote-lines";

import { approveQuoteAction } from "../../actions";

export interface PriceLine {
  /** The form field this price is posted as. */
  name: string;
  label: string;
  quantity: number;
  defaultPrice: string;
  /** The lowest price allowed: a quote's only item cannot be free, one line among several can. */
  min: string;
}

const fieldClass = "h-12 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const amount = (text: string) => {
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : 0;
};

/**
 * The owner's approval form. The breakdown under the boxes follows every keystroke, and sales tax is
 * worked out for them. The server repeats the same sum (priceBreakdown) when the form is sent, so what
 * shows here is what is saved.
 */
export function PriceForm({
  quoteId,
  lines,
  defaultSetupFee,
  defaultShipping,
  taxRate,
}: {
  quoteId: string;
  lines: PriceLine[];
  defaultSetupFee: string;
  defaultShipping: string;
  taxRate: number;
}) {
  const [prices, setPrices] = useState(() => lines.map((line) => line.defaultPrice));
  const [setupFee, setSetupFee] = useState(defaultSetupFee);
  const [shipping, setShipping] = useState(defaultShipping);
  const [chargeTax, setChargeTax] = useState(true);

  const price = priceBreakdown(
    lines.map((line, index) => ({ quantity: line.quantity, perPiece: amount(prices[index] ?? "") })),
    amount(setupFee),
    amount(shipping),
    chargeTax ? taxRate : 0,
  );
  const percent = `${Number((taxRate * 100).toFixed(3))}%`;
  const many = lines.length > 1;

  return (
    <form id="approve-form" action={approveQuoteAction} className="mt-5">
      <input type="hidden" name="id" value={quoteId} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {lines.map((line, index) => (
          <label key={line.name} className={`flex flex-col gap-1.5 text-sm text-slate ${many ? "sm:col-span-3" : ""}`}>
            {line.label}
            <Input
              name={line.name}
              type="number"
              inputMode="decimal"
              min={line.min}
              max="10000"
              step="0.01"
              required
              value={prices[index] ?? ""}
              onChange={(event) => setPrices((current) => current.map((value, at) => (at === index ? event.target.value : value)))}
              className={`${fieldClass} ${many ? "sm:max-w-xs" : ""}`}
            />
          </label>
        ))}
        <label className="flex flex-col gap-1.5 text-sm text-slate">
          Setup fee (USD)
          <Input name="setupFee" type="number" inputMode="decimal" min="0" max="10000" step="0.01" required value={setupFee} onChange={(event) => setSetupFee(event.target.value)} className={fieldClass} />
        </label>
        <label className="flex flex-col gap-1.5 text-sm text-slate">
          Shipping (USD)
          <Input name="otherCharges" type="number" inputMode="decimal" min="0" max="100000" step="0.01" value={shipping} onChange={(event) => setShipping(event.target.value)} className={fieldClass} />
        </label>
      </div>

      <label className="mt-4 flex items-center gap-2 text-sm">
        <input type="checkbox" name="chargeTax" value="yes" checked={chargeTax} onChange={(event) => setChargeTax(event.target.checked)} />
        Charge {percent} sales tax
      </label>

      <dl aria-live="polite" className="mt-4 flex flex-col gap-2 rounded-xl border border-line p-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-slate">Items</dt>
          <dd className="font-semibold">{dollars.format(price.itemsCents / 100)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate">Setup fee</dt>
          <dd className="font-semibold">{dollars.format(price.setupCents / 100)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate">Shipping</dt>
          <dd className="font-semibold">{dollars.format(price.shippingCents / 100)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate">{chargeTax ? `Sales tax (${percent} of items and setup)` : "Sales tax"}</dt>
          <dd className="font-semibold">{chargeTax ? dollars.format(price.taxCents / 100) : "Not charged"}</dd>
        </div>
        <div className="flex justify-between gap-4 border-t border-line pt-2 text-base">
          <dt className="font-semibold">Total the customer pays</dt>
          <dd className="font-semibold">{dollars.format(price.totalCents / 100)}</dd>
        </div>
      </dl>
    </form>
  );
}
