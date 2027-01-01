import type { Metadata } from "next";

import {
  BUSINESS_SHEET,
  GARMENT_COSTS,
  GARMENT_MARKUP_PERCENT,
  GIFT_SHEET,
  JACKET_BACK_SHEET,
  OWN_ITEM_PRICES,
  OWN_ITEM_RUSH,
  RATE_CARD,
  SETUP_FEE,
  STOLE_RUSH_BUSINESS_DAYS,
  STOLE_RUSH_OPTIONS,
  STOLE_SHEET,
  SUPPLIED_EMBROIDERY_SHEET,
  type StolePlacementKind,
} from "@/config/pricing";
import { estimateQuote, suppliedEach } from "@/domain/pricing";
import { requireAdmin } from "@/server/auth";

import { AdminShell } from "../admin-shell";
import { money } from "../format";
import { PrintButton } from "../invoices/[id]/slip/print-button";
import { StoleArt } from "./stole-art";

export const metadata: Metadata = { title: "Pricing" };

type Sheet = ReadonlyArray<{ minQuantity: number; each: number }>;

const cardClass = "rounded-xl border border-line bg-charcoal p-5 md:p-6 break-inside-avoid";
const cellClass = "border-t border-line px-3 py-2 text-right font-semibold tabular-nums whitespace-nowrap";
const headClass = "px-3 py-2 text-right text-sm print:text-xs font-semibold text-slate whitespace-nowrap";

/** "1", "2–4", "144+": the pieces each step covers. */
function stepLabel(sheet: Sheet, index: number): string {
  const from = sheet[index]!.minQuantity;
  const next = sheet[index + 1];
  if (next === undefined) return `${from}+`;
  return next.minQuantity - 1 === from ? `${from}` : `${from}–${next.minQuantity - 1}`;
}

function StepTable({ sheet, caption }: { sheet: Sheet; caption: string }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className={`${headClass} text-left`}>
              Pieces
            </th>
            {sheet.map((_, index) => (
              <th key={index} scope="col" className={headClass}>
                {stepLabel(sheet, index)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="border-t border-line px-3 py-2 text-left font-normal text-slate">
              Each
            </th>
            {sheet.map((step, index) => (
              <td key={index} className={cellClass}>
                {money(step.each)}
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

const stoleKinds = Object.keys(STOLE_SHEET) as StolePlacementKind[];

/** "$25 per text placement", as the sheet words each price. */
const stolePriceWords: Record<StolePlacementKind, string> = {
  text: "per text placement",
  longText: "long text phrase",
  logo: "per logo",
};

const suppliedCategories = (Object.keys(GARMENT_COSTS) as Array<keyof typeof GARMENT_COSTS>).filter(
  (category) => GARMENT_COSTS[category] !== undefined,
);

/** One gift with a logo on a garment we supply, priced the way the chat prices it. */
function giftOne(category: (typeof suppliedCategories)[number]): number | null {
  const estimate = estimateQuote({
    category,
    decorationMethod: "embroidery",
    quantity: 1,
    requestedDate: null,
    designKind: "logo",
    forCompany: false,
  });
  return estimate?.perPieceLow ?? null;
}

export default async function PricingPage() {
  await requireAdmin();

  return (
    <AdminShell active="pricing">
      <div className="mx-auto max-w-6xl px-5 py-8 md:px-8 lg:py-10 print:max-w-none print:p-0">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight md:text-3xl">Pricing</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate">
              The embroidery price list. Prices are per piece for one design, up to left-chest size, before sales tax and
              any shipping. The website chat and text quotes use these same numbers.
            </p>
          </div>
          <div className="print:hidden">
            <PrintButton label="Print price list" />
          </div>
        </div>

        <div className="mt-8 grid gap-5 lg:grid-cols-2">
          <section aria-labelledby="gift-heading" className={cardClass}>
            <h2 id="gift-heading" className="text-lg font-semibold">
              Personal &amp; gifts
            </h2>
            <p className="mt-1 text-sm text-slate">On items they bring. One simple price, setup included.</p>
            <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
              <dt>Name or text, first piece</dt>
              <dd className="text-right font-semibold">{money(GIFT_SHEET.text.first)}</dd>
              <dt className="text-slate">Each extra piece, same text</dt>
              <dd className="text-right font-semibold">{money(GIFT_SHEET.text.eachAfter)}</dd>
              <dt>Logo or picture, first piece</dt>
              <dd className="text-right font-semibold">{money(GIFT_SHEET.logo.first)}</dd>
              <dt className="text-slate">Each extra piece, same design</dt>
              <dd className="text-right font-semibold">{money(GIFT_SHEET.logo.eachAfter)}</dd>
            </dl>
          </section>

          <section aria-labelledby="more-heading" className={cardClass}>
            <h2 id="more-heading" className="text-lg font-semibold">
              More
            </h2>
            <p className="mt-1 text-sm text-slate">Bigger designs and other items they bring.</p>
            <dl className="mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
              <dt>Shirt or hoodie back, each (plus {money(SETUP_FEE)} setup for a logo)</dt>
              <dd className="text-right font-semibold">{money(OWN_ITEM_PRICES.largeBack)}</dd>
              <dt>Sash, flat, no setup (stoles: see the stole sheet)</dt>
              <dd className="text-right font-semibold">{money(OWN_ITEM_PRICES.sash)}</dd>
            </dl>
          </section>
        </div>

        <section aria-labelledby="stole-heading" className={`${cardClass} mt-5`}>
          <h2 id="stole-heading" className="text-lg font-semibold">
            Stole embroidery
          </h2>
          <p className="mt-1 text-sm text-slate">
            On stoles they bring, priced by each placement. A stole with more than one adds them up. No setup.
          </p>
          <ul className="mt-6 grid gap-6 sm:grid-cols-3">
            {stoleKinds.map((kind) => (
              <li key={kind} className="text-center">
                <p className="inline-block rounded-md bg-raised px-3 py-1 text-xs font-semibold uppercase tracking-wide">
                  {STOLE_SHEET[kind].label}
                </p>
                <div className="mt-4">
                  <StoleArt kind={kind} label={`Example: ${STOLE_SHEET[kind].label}`} />
                </div>
                <p className="mt-4 text-3xl font-semibold tabular-nums">{money(STOLE_SHEET[kind].each)}</p>
                <p className="text-xs font-semibold uppercase tracking-wide">{stolePriceWords[kind]}</p>
                <p className="mx-auto mt-1 max-w-56 text-sm text-slate">{STOLE_SHEET[kind].note}</p>
              </li>
            ))}
          </ul>
          <div className="mt-6 rounded-xl border border-line p-4">
            <h3 className="text-sm font-semibold uppercase tracking-wide">Rush options (if needed)</h3>
            <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
              {STOLE_RUSH_OPTIONS.map((option) => (
                <div key={option.title}>
                  <dt className="font-semibold uppercase">{option.title}</dt>
                  <dd className="font-semibold uppercase">{option.charge}</dd>
                  <dd className="text-xs text-slate">{option.condition}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p className="mt-3 text-xs text-slate print:hidden">
            Staff note: the sheet does not say whether the $50 rush fee is per stole or per order. The chat and texts
            give no automatic price for a stole needed within {STOLE_RUSH_BUSINESS_DAYS} business days, so you price
            those.
          </p>
        </section>

        <section aria-labelledby="business-heading" className={`${cardClass} mt-5`}>
          <h2 id="business-heading" className="text-lg font-semibold">
            Business &amp; teams
          </h2>
          <p className="mt-1 text-sm text-slate">
            On items they bring, per piece by how many they order. Logo setup {money(SETUP_FEE)} once, kept on file so
            reorders have none. Names or text have no setup.
          </p>
          <StepTable sheet={BUSINESS_SHEET} caption="Business embroidery price each by quantity" />
        </section>

        <section aria-labelledby="jacket-heading" className={`${cardClass} mt-5`}>
          <h2 id="jacket-heading" className="text-lg font-semibold">
            Jacket backs
          </h2>
          <p className="mt-1 text-sm text-slate">
            On their jacket, one large design on the back. Plus {money(SETUP_FEE)} setup for a logo. Very large or
            detailed designs are priced by stitch count.
          </p>
          <StepTable sheet={JACKET_BACK_SHEET} caption="Jacket back price each by quantity" />
        </section>

        <section aria-labelledby="supplied-heading" className={`${cardClass} mt-5`}>
          <h2 id="supplied-heading" className="text-lg font-semibold">
            Garments we supply
          </h2>
          <p className="mt-1 text-sm text-slate">
            Garment plus one logo, per piece: our cost plus {GARMENT_MARKUP_PERCENT}%, plus the embroidery step below.
            Business orders add {money(SETUP_FEE)} setup once for a new logo. Other styles are priced by hand.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Price each for garments we supply, by quantity</caption>
              <thead>
                <tr>
                  <th scope="col" className={`${headClass} text-left`}>
                    Garment
                  </th>
                  <th scope="col" className={headClass}>
                    Our cost
                  </th>
                  <th scope="col" className={headClass}>
                    Gift, 1 piece
                    <span className="block font-normal">setup included</span>
                  </th>
                  {SUPPLIED_EMBROIDERY_SHEET.map((_, index) => (
                    <th key={index} scope="col" className={headClass}>
                      {stepLabel(SUPPLIED_EMBROIDERY_SHEET, index)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {suppliedCategories.map((category) => (
                  <tr key={category}>
                    <th scope="row" className="border-t border-line px-3 py-2 text-left font-normal">
                      {RATE_CARD[category].suggestedStyle}
                    </th>
                    <td className={`${cellClass} font-normal text-slate`}>{money(GARMENT_COSTS[category] ?? null)}</td>
                    <td className={cellClass}>{money(giftOne(category))}</td>
                    {SUPPLIED_EMBROIDERY_SHEET.map((step) => (
                      <td key={step.minQuantity} className={cellClass}>
                        {money(suppliedEach(category, step.minQuantity))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section aria-labelledby="rush-heading" className={`${cardClass} mt-5 print:hidden`}>
          <h2 id="rush-heading" className="text-lg font-semibold">
            Rush on items they bring (staff only)
          </h2>
          <p className="mt-1 text-sm text-slate">
            Added to the embroidery price, never to setup, and never shown or named to the customer. Not used for stoles,
            which follow the stole sheet above. Counted in business
            days (Monday to Friday) to the in-hands date. Left off the printed list.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <caption className="sr-only">Hidden rush percent by business days</caption>
              <thead>
                <tr>
                  <th scope="col" className={`${headClass} text-left`}>
                    Business days
                  </th>
                  {OWN_ITEM_RUSH.map((step) => (
                    <th key={step.maxBusinessDays} scope="col" className={headClass}>
                      {step.maxBusinessDays === 0 ? "Same day" : step.maxBusinessDays}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="border-t border-line px-3 py-2 text-left font-normal text-slate">
                    Added
                  </th>
                  {OWN_ITEM_RUSH.map((step) => (
                    <td key={step.maxBusinessDays} className={cellClass}>
                      {step.percent}%
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
