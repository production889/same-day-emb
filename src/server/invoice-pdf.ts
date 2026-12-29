import "server-only";

import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

import { landing, site } from "@/config/site";
import { formatCents } from "@/domain/invoice";
import { invoiceDocument, type DocumentSource, type InvoiceDocument } from "@/domain/invoice-document";

/** US Letter, in points. */
const WIDTH = 612;
const HEIGHT = 792;
const MARGIN = 48;
const RIGHT = WIDTH - MARGIN;

const INK = rgb(0x0d / 255, 0x11 / 255, 0x17 / 255);
const LIME = rgb(0xda / 255, 0xf7 / 255, 0x62 / 255);
const GREY = rgb(0x5b / 255, 0x65 / 255, 0x76 / 255);
const LINE = rgb(0.85, 0.86, 0.88);
const WHITE = rgb(1, 1, 1);

/** Columns of the line table: where each right-aligned number ends. */
const QTY_RIGHT = 372;
const UNIT_RIGHT = 460;
const AMOUNT_RIGHT = RIGHT;
const DESCRIPTION_WIDTH = 300;

/** The PDF's built-in fonts only know Western European letters: swap the rest for the nearest plain ones. */
export function pdfSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u00D7/g, "x")
    .replace(/\u2026/g, "...")
    .replace(/[\u00B7\u2022]/g, "-")
    .replace(/\s/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF]/gu, "?");
}

/** Splits text into lines no wider than `width`. */
export function wrap(text: string, font: Pick<PDFFont, "widthOfTextAtSize">, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of pdfSafe(text).split(/ {2,}|\n/)) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || line === "") line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

interface Options {
  /** Where the customer pays, shown as a button while the invoice is unpaid. */
  payUrl: string | null;
}

/** Draws a finished invoice as a PDF, laid out like the Invoice Fly invoices the owner uses. */
export async function invoicePdf(document: InvoiceDocument, options: Options): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${document.number}`);
  pdf.setAuthor(site.parent);
  pdf.setCreator(site.parent);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const pages: PDFPage[] = [];
  let page = pdf.addPage([WIDTH, HEIGHT]);
  pages.push(page);
  let y = HEIGHT - MARGIN;

  const text = (value: string, x: number, at: number, size: number, font: PDFFont = regular, color = INK) =>
    page.drawText(pdfSafe(value), { x, y: at, size, font, color });
  const textRight = (value: string, right: number, at: number, size: number, font: PDFFont = regular, color = INK) =>
    text(value, right - font.widthOfTextAtSize(pdfSafe(value), size), at, size, font, color);
  const rule = (at: number) => page.drawLine({ start: { x: 0, y: at }, end: { x: WIDTH, y: at }, thickness: 0.75, color: LINE });

  const tableHeader = () => {
    page.drawRectangle({ x: 0, y: y - 22, width: WIDTH, height: 22, color: LIME });
    text("Description", MARGIN, y - 15, 8.5, bold);
    textRight("Quantity", QTY_RIGHT, y - 15, 8.5, bold);
    textRight("Unit price", UNIT_RIGHT, y - 15, 8.5, bold);
    textRight("Amount", AMOUNT_RIGHT, y - 15, 8.5, bold);
    y -= 22;
  };
  /** Starts a new page when the next block would run into the footer. */
  const room = (needed: number, withHeader: boolean) => {
    if (y - needed > MARGIN + 40) return;
    page = pdf.addPage([WIDTH, HEIGHT]);
    pages.push(page);
    y = HEIGHT - MARGIN;
    if (withHeader) tableHeader();
  };

  // --- Shop ---------------------------------------------------------------------------------------
  // The site's bolt mark, drawn from the same path as the logo.
  page.drawSvgPath("M16 2 5 13.5h10L7 30", { x: MARGIN, y: y + 2, scale: 1.35, borderColor: INK, borderWidth: 3.25 * 1.35, borderLineCap: 1 });
  text(site.parent, MARGIN + 42, y - 18, 15, bold);
  text(landing.headerNote, MARGIN + 42, y - 32, 9, regular, GREY);
  textRight(`Text us: ${landing.textNumber}`, RIGHT, y - 8, 9, regular, GREY);
  textRight(site.headquarters, RIGHT, y - 21, 9, regular, GREY);
  y -= 76;

  text(site.parent, MARGIN, y, 16, bold);
  textRight("INVOICE", RIGHT, y, 16, bold);
  y -= 14;
  rule(y);
  y -= 22;

  // --- Bill to and invoice facts ------------------------------------------------------------------
  const factsTop = y;
  text("BILL TO:", MARGIN, y, 8, bold, GREY);
  let billY = y;
  for (const line of wrap(document.billTo.name, bold, 13, 230)) {
    text(line, MARGIN + 52, billY - 2, 13, bold);
    billY -= 16;
  }
  for (const line of document.billTo.lines) {
    for (const part of wrap(line, regular, 9, 230)) {
      text(part, MARGIN + 52, billY, 9, regular, GREY);
      billY -= 12;
    }
  }
  const facts: Array<[string, string]> = [
    ["NUMBER:", document.number],
    ["DATE:", document.date],
    ["DUE DATE:", document.due],
    ...(document.terms ? ([["TERMS:", document.terms]] as Array<[string, string]>) : []),
  ];
  let factY = factsTop;
  for (const [label, value] of facts) {
    textRight(label, RIGHT - 92, factY, 8, bold, GREY);
    textRight(value, RIGHT, factY, 9);
    factY -= 13;
  }
  y = Math.min(billY, factY) - 14;

  // --- Lines --------------------------------------------------------------------------------------
  tableHeader();
  for (const row of document.rows) {
    const title = wrap(row.title, bold, 9.5, DESCRIPTION_WIDTH);
    const details = row.details.flatMap((detail) => wrap(detail, regular, 8, DESCRIPTION_WIDTH));
    const height = 16 + title.length * 12 + details.length * 10 + 6;
    room(height, true);
    let rowY = y - 16;
    textRight(String(row.quantity), QTY_RIGHT, rowY, 9);
    textRight(row.unitCents === null ? "" : formatCents(row.unitCents), UNIT_RIGHT, rowY, 9);
    textRight(row.amountCents === null ? "" : row.amountCents < 0 ? `-${formatCents(-row.amountCents)}` : formatCents(row.amountCents), AMOUNT_RIGHT, rowY, 9);
    for (const line of title) {
      text(line, MARGIN, rowY, 9.5, bold);
      rowY -= 12;
    }
    for (const line of details) {
      text(line, MARGIN, rowY + 1, 8, regular, GREY);
      rowY -= 10;
    }
    y -= height;
    rule(y);
  }

  // --- Totals -------------------------------------------------------------------------------------
  const totalsRows: Array<[string, string]> = [
    ["SUBTOTAL:", formatCents(document.subtotalCents)],
    ...(document.discountCents > 0 ? ([["DISCOUNT:", `-${formatCents(document.discountCents)}`]] as Array<[string, string]>) : []),
    ...(document.taxCents > 0 ? ([["TAX:", formatCents(document.taxCents)]] as Array<[string, string]>) : []),
    ["TOTAL:", formatCents(document.totalCents)],
    ["PAID:", formatCents(document.paidCents)],
  ];
  room(totalsRows.length * 14 + 90, false);
  y -= 26;
  for (const [label, value] of totalsRows) {
    textRight(label, RIGHT - 80, y, 9, bold);
    textRight(value, RIGHT, y, 9);
    y -= 14;
  }
  y -= 10;
  const barTop = y;
  page.drawRectangle({ x: 330, y: barTop - 30, width: WIDTH - 330, height: 30, color: INK });
  text("BALANCE DUE", 348, barTop - 19, 11, bold, WHITE);
  textRight(formatCents(document.balanceCents), AMOUNT_RIGHT, barTop - 19, 11, bold, WHITE);

  if (document.status === "paid") {
    page.drawRectangle({ x: MARGIN, y: barTop - 34, width: 92, height: 34, borderColor: INK, borderWidth: 3 });
    text("PAID", MARGIN + 18, barTop - 25, 20, bold);
  } else if (document.status === "void") {
    text("VOID", MARGIN, barTop - 25, 20, bold, GREY);
  } else if (options.payUrl) {
    text("Click here to pay online:", MARGIN, barTop - 4, 8, bold);
    page.drawRectangle({ x: MARGIN, y: barTop - 32, width: 92, height: 22, color: LIME });
    text("Pay now", MARGIN + 25, barTop - 25, 10, bold);
    linkArea(pdf, page, [MARGIN, barTop - 32, MARGIN + 92, barTop - 10], options.payUrl);
  }
  y = barTop - 52;

  if (document.notes) {
    const lines = wrap(document.notes, regular, 8.5, RIGHT - MARGIN);
    room(lines.length * 11 + 20, false);
    text("Notes", MARGIN, y, 9, bold);
    y -= 13;
    for (const line of lines) {
      text(line, MARGIN, y, 8.5, regular, GREY);
      y -= 11;
    }
  }

  // --- Footer on every page -----------------------------------------------------------------------
  pages.forEach((each, index) => {
    const footer = pdfSafe(`Thank you for your order. Questions? Text us at ${landing.textNumber}.`);
    each.drawText(footer, { x: (WIDTH - regular.widthOfTextAtSize(footer, 8)) / 2, y: MARGIN - 8, size: 8, font: regular, color: GREY });
    const count = `${index + 1}/${pages.length}`;
    each.drawText(count, { x: (WIDTH - regular.widthOfTextAtSize(count, 8)) / 2, y: MARGIN - 22, size: 8, font: regular, color: GREY });
  });

  return pdf.save();
}

/** Makes a rectangle of the page open `url` when clicked. */
function linkArea(pdf: PDFDocument, page: PDFPage, rect: [number, number, number, number], url: string) {
  const annotation = pdf.context.register(
    pdf.context.obj({
      Type: "Annot",
      Subtype: "Link",
      Rect: rect,
      Border: [0, 0, 0],
      A: { Type: "Action", S: "URI", URI: PDFString.of(url) },
    }),
  );
  page.node.set(PDFName.of("Annots"), pdf.context.obj([annotation]));
}

/** The PDF download for a finished invoice, as both the back office and the customer's link serve it. */
export async function invoicePdfResponse(invoice: DocumentSource & { stripe_url: string | null }): Promise<Response> {
  const document = invoiceDocument(invoice);
  const bytes = await invoicePdf(document, { payUrl: invoice.status === "open" ? invoice.stripe_url : null });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Invoice-${document.number.replace(/[^A-Za-z0-9-]/g, "")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
