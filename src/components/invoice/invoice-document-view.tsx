import { LogoMark } from "@/components/brand/logo";
import { formatCents } from "@/domain/invoice";
import type { InvoiceDocument } from "@/domain/invoice-document";
import { GRADIENT_FADE, lighten, textOn, type FontSize, type InvoiceLook, type LineSpacing, type LogoSize } from "@/domain/invoice-look";

import { SheetColors } from "./sheet-colors";

/*
 * The finished invoice as a sheet of paper, drawn like the PDF (src/server/invoice-pdf.ts) in the look set
 * on the Customize screen. Its colors are the invoice's own, not the page's theme, so it looks the same in
 * the back office and on the customer's page.
 *
 * The chosen color can be any color, and the Content Security Policy allows no inline style attributes, so
 * it arrives as CSS variables: from a <style> element carrying the page's nonce when rendered on the
 * server, or set with sheetColorVariables() from a script (the Customize screen's live preview).
 */
const INK = "text-[#0d1117]";
const GREY = "text-[#5b6576]";

export const SHEET_SELECTOR = "[data-invoice-sheet]";

/** The CSS variables that color a sheet. The values are checked "#rrggbb" colors, safe to put in a style rule. */
export function sheetColorVariables(look: Pick<InvoiceLook, "color" | "gradient">): Record<string, string> {
  const on = textOn(look.color);
  return {
    "--inv-accent": look.color,
    "--inv-accent-end": look.gradient ? lighten(look.color, GRADIENT_FADE) : look.color,
    "--inv-on": on,
    // Labels take the color when it reads on white; a light color (like the lime) leaves them grey.
    "--inv-label": on === "#ffffff" ? look.color : "#5b6576",
  };
}

const FONT_CLASSES: Record<FontSize, string> = { s: "text-[13px]", m: "text-[14px]", l: "text-[15.5px]", xl: "text-[17px]" };
const SPACING_CLASSES: Record<LineSpacing, string> = { tight: "leading-tight", normal: "leading-normal", loose: "leading-loose" };
const LOGO_CLASSES: Record<LogoSize, string> = { small: "h-8", medium: "h-12", big: "h-16", huge: "h-24" };

function amount(cents: number | null): string {
  if (cents === null) return "";
  return cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents);
}

interface Props {
  document: InvoiceDocument;
  payUrl: string | null;
  look: InvoiceLook;
  /** Where the uploaded logo is served; null shows the Same Day Embroidery logo. */
  logoUrl: string | null;
  /** The page's CSP nonce, for the <style> element that colors the sheet. Leave out when a script sets the colors. */
  nonce?: string;
  className?: string;
}

export function InvoiceDocumentView({ document, payUrl, look, logoUrl, nonce, className = "" }: Props) {
  const totals: Array<[string, string]> = [
    ["Subtotal", formatCents(document.subtotalCents)],
    ...(document.discountCents > 0 ? ([["Discount", `-${formatCents(document.discountCents)}`]] as Array<[string, string]>) : []),
    ...(document.taxCents > 0 ? ([["Tax", formatCents(document.taxCents)]] as Array<[string, string]>) : []),
    ["Total", formatCents(document.totalCents)],
    ["Paid", formatCents(document.paidCents)],
  ];
  const facts: Array<[string, string]> = [
    ["Number", document.number],
    ...(document.poNumber ? ([["PO number", document.poNumber]] as Array<[string, string]>) : []),
    ["Date", document.date],
    ["Due date", document.due],
    ...(document.terms ? ([["Terms", document.terms]] as Array<[string, string]>) : []),
  ];
  const contact = [look.phone, look.email, look.address, look.website].filter((line) => line.trim() !== "");
  const variables = Object.entries(sheetColorVariables(look))
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
  const band = "bg-linear-to-r from-(--inv-accent) to-(--inv-accent-end) text-(--inv-on)";

  return (
    <article
      data-invoice-sheet=""
      aria-label={`Invoice ${document.number}`}
      className={`overflow-hidden bg-white ${INK} ${FONT_CLASSES[look.fontSize]} ${SPACING_CLASSES[look.lineSpacing]} shadow-md [--sde-lime:#0d1117] ${className}`}
    >
      {nonce !== undefined ? (
        <>
          {/* The <style> colors the first page load; SheetColors keeps them after moving between pages. */}
          <style nonce={nonce}>{`${SHEET_SELECTOR}{${variables}}`}</style>
          <SheetColors variables={sheetColorVariables(look)} />
        </>
      ) : null}
      <header className="flex flex-wrap items-start justify-between gap-4 px-6 pt-8 sm:px-10">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- next/image sets an inline style, which the CSP blocks.
          <img src={logoUrl} alt={look.businessName} className={`${LOGO_CLASSES[look.logoSize]} w-auto max-w-[60%] object-contain`} />
        ) : (
          <LogoMark className={`${LOGO_CLASSES[look.logoSize]} max-w-[60%] object-contain`} alt={look.businessName} />
        )}
        <div className={`text-right text-[0.8em] ${GREY}`}>
          {contact.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      </header>

      <div className="mt-6 flex items-end justify-between gap-4 border-b border-[#d9dbe0] px-6 pb-3 sm:px-10">
        <div>
          <p className="text-[1.4em] leading-tight font-bold">{look.title || look.businessName}</p>
          {document.headline ? <p className={`text-[0.85em] ${GREY}`}>{document.headline}</p> : null}
        </div>
        <p className="text-[1.4em] leading-tight font-bold">INVOICE</p>
      </div>

      <div className="flex flex-wrap justify-between gap-6 px-6 py-5 sm:px-10">
        <div className="flex gap-3">
          <p className="pt-1 text-[0.75em] font-bold text-(--inv-label) uppercase">Bill to:</p>
          <div>
            <p className="text-[1.25em] leading-snug font-bold">{document.billTo.name}</p>
            {document.billTo.lines.map((line) => (
              <p key={line} className={`text-[0.8em] ${GREY}`}>
                {line}
              </p>
            ))}
          </div>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 text-[0.8em]">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="text-right font-bold text-(--inv-label) uppercase">{label}:</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <table className="w-full border-collapse text-left text-[0.9em]">
        <thead className={band}>
          <tr className="text-[0.85em]">
            <th scope="col" className="py-2 pr-2 pl-4 font-bold sm:pr-3 sm:pl-10">
              Description
            </th>
            <th scope="col" className="px-2 py-2 text-right font-bold sm:px-3">
              Quantity
            </th>
            <th scope="col" className="px-2 py-2 text-right font-bold sm:px-3">
              Unit price
            </th>
            <th scope="col" className="py-2 pr-4 pl-2 text-right font-bold sm:pr-10 sm:pl-3">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {document.rows.map((row, index) => (
            <tr key={index} className="border-b border-[#d9dbe0] align-top">
              <td className="py-3 pr-2 pl-4 sm:pr-3 sm:pl-10">
                <p className="font-semibold">{row.title}</p>
                {row.details.map((detail) => (
                  <p key={detail} className={`text-[0.85em] ${GREY}`}>
                    {detail}
                  </p>
                ))}
              </td>
              <td className="px-2 py-3 text-right tabular-nums sm:px-3">{row.quantity}</td>
              <td className="px-2 py-3 text-right tabular-nums sm:px-3">{amount(row.unitCents)}</td>
              <td className="py-3 pr-4 pl-2 text-right tabular-nums sm:pr-10 sm:pl-3">{amount(row.amountCents)}</td>
            </tr>
          ))}
        </tbody>
        {document.pieces > 0 ? (
          <tfoot>
            <tr className="border-b border-[#d9dbe0]">
              <th scope="row" className="py-2 pr-2 pl-4 text-right text-[0.85em] font-bold uppercase sm:pr-3 sm:pl-10">
                Total pieces:
              </th>
              <td className="px-2 py-2 text-right font-bold tabular-nums sm:px-3">{document.pieces}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        ) : null}
      </table>

      <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 px-6 pt-5 text-[0.9em] sm:px-10">
        {totals.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-right font-bold uppercase">{label}:</dt>
            <dd className="text-right tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
        <div className="px-6 pb-1 sm:px-10">
          {document.status === "paid" ? (
            <p className="rounded-md border-4 border-[#0d1117] px-3 py-0.5 text-[1.6em] font-bold tracking-widest">PAID</p>
          ) : document.status === "void" ? (
            <p className={`text-[1.6em] font-bold ${GREY}`}>VOID</p>
          ) : payUrl ? (
            <>
              <p className="text-[0.8em] font-bold">Click here to pay online:</p>
              <a href={payUrl} className={`mt-1 inline-flex h-9 items-center px-6 text-[0.9em] font-bold ${band} hover:brightness-95`}>
                Pay now
              </a>
            </>
          ) : null}
        </div>
        <p className="ml-auto flex w-full max-w-sm items-center justify-between bg-[#0d1117] px-6 py-3 font-bold text-white sm:px-10">
          <span>BALANCE DUE</span>
          <span className="tabular-nums">{formatCents(document.balanceCents)}</span>
        </p>
      </div>

      {document.notes ? (
        <div className="px-6 pt-6 sm:px-10">
          <p className="font-bold">Notes</p>
          <p className={`text-[0.85em] whitespace-pre-line ${GREY}`}>{document.notes}</p>
        </div>
      ) : null}

      {look.terms.trim() !== "" ? (
        <div className="px-6 pt-6 sm:px-10">
          <p className="font-bold">Terms and conditions</p>
          <p className={`text-[0.8em] whitespace-pre-line ${GREY}`}>{look.terms.trim()}</p>
        </div>
      ) : null}

      <p className={`px-6 pt-10 pb-6 text-center text-[0.8em] ${GREY}`}>
        {look.phone ? `Thank you for your order. Questions? Text us at ${look.phone}.` : "Thank you for your order."}
      </p>
    </article>
  );
}
