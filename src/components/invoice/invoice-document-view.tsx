import { LogoMark } from "@/components/brand/logo";
import { landing, site } from "@/config/site";
import { formatCents } from "@/domain/invoice";
import type { InvoiceDocument } from "@/domain/invoice-document";

/*
 * The finished invoice as a sheet of paper, drawn like the PDF (src/server/invoice-pdf.ts). Its colors
 * are fixed, not the page's theme, so it looks the same in the back office and on the customer's page.
 */
const LIME = "bg-[#daf762]";
const INK = "text-[#0d1117]";
const GREY = "text-[#5b6576]";

function amount(cents: number | null): string {
  if (cents === null) return "";
  return cents < 0 ? `-${formatCents(-cents)}` : formatCents(cents);
}

export function InvoiceDocumentView({ document, payUrl }: { document: InvoiceDocument; payUrl: string | null }) {
  const totals: Array<[string, string]> = [
    ["Subtotal", formatCents(document.subtotalCents)],
    ...(document.discountCents > 0 ? ([["Discount", `-${formatCents(document.discountCents)}`]] as Array<[string, string]>) : []),
    ...(document.taxCents > 0 ? ([["Tax", formatCents(document.taxCents)]] as Array<[string, string]>) : []),
    ["Total", formatCents(document.totalCents)],
    ["Paid", formatCents(document.paidCents)],
  ];
  const facts: Array<[string, string]> = [
    ["Number", document.number],
    ["Date", document.date],
    ["Due date", document.due],
    ...(document.terms ? ([["Terms", document.terms]] as Array<[string, string]>) : []),
  ];

  return (
    <article aria-label={`Invoice ${document.number}`} className={`overflow-hidden bg-white ${INK} shadow-md [--sde-lime:#0d1117]`}>
      <header className="flex flex-wrap items-start justify-between gap-4 px-6 pt-8 sm:px-10">
        <div className="flex items-center gap-3">
          <LogoMark className="h-11" />
          <div>
            <p className="text-lg leading-tight font-bold">{site.parent}</p>
            <p className={`text-xs ${GREY}`}>{landing.headerNote}</p>
          </div>
        </div>
        <div className={`text-right text-xs ${GREY}`}>
          <p>Text us: {landing.textNumber}</p>
          <p>{site.headquarters}</p>
        </div>
      </header>

      <div className="mt-8 flex items-end justify-between gap-4 border-b border-[#d9dbe0] px-6 pb-3 sm:px-10">
        <p className="text-xl font-bold">{site.parent}</p>
        <p className="text-xl font-bold">INVOICE</p>
      </div>

      <div className="flex flex-wrap justify-between gap-6 px-6 py-5 sm:px-10">
        <div className="flex gap-3">
          <p className={`pt-1 text-[0.6875rem] font-bold uppercase ${GREY}`}>Bill to:</p>
          <div>
            <p className="text-lg leading-snug font-bold">{document.billTo.name}</p>
            {document.billTo.lines.map((line) => (
              <p key={line} className={`text-xs ${GREY}`}>
                {line}
              </p>
            ))}
          </div>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 text-xs">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className={`text-right font-bold uppercase ${GREY}`}>{label}:</dt>
              <dd className="text-right">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs sm:text-sm">
          <thead className={LIME}>
            <tr className="text-xs">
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
                    <p key={detail} className={`text-xs ${GREY}`}>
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
        </table>
      </div>

      <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-6 gap-y-1 px-6 pt-5 text-sm sm:px-10">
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
            <p className="rounded-md border-4 border-[#0d1117] px-3 py-0.5 text-2xl font-bold tracking-widest">PAID</p>
          ) : document.status === "void" ? (
            <p className={`text-2xl font-bold ${GREY}`}>VOID</p>
          ) : payUrl ? (
            <>
              <p className="text-xs font-bold">Click here to pay online:</p>
              <a href={payUrl} className={`mt-1 inline-flex h-9 items-center px-6 text-sm font-bold ${LIME} hover:brightness-95`}>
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
          <p className="text-sm font-bold">Notes</p>
          <p className={`text-xs whitespace-pre-line ${GREY}`}>{document.notes}</p>
        </div>
      ) : null}

      <p className={`px-6 pt-10 pb-6 text-center text-xs ${GREY}`}>Thank you for your order. Questions? Text us at {landing.textNumber}.</p>
    </article>
  );
}
