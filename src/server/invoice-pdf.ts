import "server-only";

import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFFont, type PDFPage, type RGB } from "pdf-lib";

import { formatCents } from "@/domain/invoice";
import { invoiceDocument, type DocumentSource, type InvoiceDocument } from "@/domain/invoice-document";
import { FONT_SCALES, GRADIENT_FADE, LOGO_HEIGHTS, SPACING_SCALES, lighten, textOn, type InvoiceLook } from "@/domain/invoice-look";

import { fallbackLook, getInvoiceLogo, getInvoiceSettings, type StoredLogo } from "./invoice-settings";

/** A4, in points. Every invoice is one A4 page: a long one is shrunk to fit (see invoicePdf). */
export const WIDTH = 595.28;
export const HEIGHT = 841.89;
const MARGIN = 48;
const RIGHT = WIDTH - MARGIN;
/** The invoice is first laid out on a page this tall, then fitted onto one A4 page. */
const TALL = 20000;

const INK = rgb(0x0d / 255, 0x11 / 255, 0x17 / 255);
const GREY = rgb(0x5b / 255, 0x65 / 255, 0x76 / 255);
const LINE = rgb(0.85, 0.86, 0.88);
const WHITE = rgb(1, 1, 1);

/** Columns of the line table: where each right-aligned number ends. */
const QTY_RIGHT = WIDTH - 240;
const UNIT_RIGHT = WIDTH - 152;
const DESCRIPTION_WIDTH = QTY_RIGHT - MARGIN - 50;

function hexColor(hex: string): RGB {
  return rgb(Number.parseInt(hex.slice(1, 3), 16) / 255, Number.parseInt(hex.slice(3, 5), 16) / 255, Number.parseInt(hex.slice(5, 7), 16) / 255);
}

/** The PDF's built-in fonts only know Western European letters: swap the rest for the nearest plain ones. */
export function pdfSafe(text: string): string {
  return text
    .replace(/[\u2018\u2019\u2032]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/[\u2013\u2014\u2212]/g, "-")
    .replace(/\u00D7/g, "x")
    .replace(/\u2026/g, "...")
    .replace(/[\u00B7\u2022]/g, "-")
    .replace(/[^\S\n]/g, " ")
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/gu, "?");
}

/** Splits text into lines no wider than `width`. Line breaks in the text are kept. */
export function wrap(text: string, font: Pick<PDFFont, "widthOfTextAtSize">, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of pdfSafe(text).split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || line === "") line = next;
      else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}

interface Options {
  /** Where the customer pays, shown as a button while the invoice is unpaid. */
  payUrl: string | null;
  look?: InvoiceLook;
  logo?: StoredLogo | null;
}

/** Draws a finished invoice as a PDF, laid out like the Invoice Fly invoices the owner uses, in the look set on the Customize screen. */
export async function invoicePdf(document: InvoiceDocument, options: Options): Promise<Uint8Array> {
  const look = options.look ?? fallbackLook();
  const f = FONT_SCALES[look.fontSize];
  const sp = SPACING_SCALES[look.lineSpacing];
  const accent = hexColor(look.color);
  const onAccent = hexColor(textOn(look.color));
  // Labels take the chosen color when it reads on white; a light color (like the lime) leaves them grey.
  const label = textOn(look.color) === "#ffffff" ? accent : GREY;

  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${document.number}`);
  pdf.setAuthor(look.businessName);
  pdf.setCreator(look.businessName);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const logo = options.logo ? await (options.logo.type === "image/png" ? pdf.embedPng(options.logo.bytes) : pdf.embedJpg(options.logo.bytes)).catch(() => null) : null;

  // Laid out top-down on one tall page; at the end the page is cut to A4 and the drawing fitted onto it.
  const page = pdf.addPage([WIDTH, TALL]);
  let y = TALL - MARGIN;
  let payLink: [number, number, number, number] | null = null;

  const text = (value: string, x: number, at: number, size: number, font: PDFFont = regular, color = INK) =>
    page.drawText(pdfSafe(value), { x, y: at, size: size * f, font, color });
  const textRight = (value: string, right: number, at: number, size: number, font: PDFFont = regular, color = INK) =>
    text(value, right - font.widthOfTextAtSize(pdfSafe(value), size * f), at, size, font, color);
  const rule = (at: number) => page.drawLine({ start: { x: 0, y: at }, end: { x: WIDTH, y: at }, thickness: 0.75, color: LINE });
  /** A band of the chosen color, faded toward white from left to right when the look asks for a gradient. */
  const band = (x: number, bottom: number, width: number, height: number) => {
    if (!look.gradient) {
      page.drawRectangle({ x, y: bottom, width, height, color: accent });
      return;
    }
    const steps = 48;
    for (let step = 0; step < steps; step += 1) {
      page.drawRectangle({ x: x + (width / steps) * step, y: bottom, width: width / steps + 0.5, height, color: hexColor(lighten(look.color, (step / steps) * GRADIENT_FADE)) });
    }
  };

  const headerHeight = 22 * f;
  const tableHeader = () => {
    band(0, y - headerHeight, WIDTH, headerHeight);
    const at = y - headerHeight + 7 * f;
    text("Description", MARGIN, at, 8.5, bold, onAccent);
    textRight("Quantity", QTY_RIGHT, at, 8.5, bold, onAccent);
    textRight("Unit price", UNIT_RIGHT, at, 8.5, bold, onAccent);
    textRight("Amount", RIGHT, at, 8.5, bold, onAccent);
    y -= headerHeight;
  };

  // --- Shop ---------------------------------------------------------------------------------------
  const logoHeight = LOGO_HEIGHTS[look.logoSize];
  if (logo) {
    const width = Math.min(220, (logo.width / logo.height) * logoHeight);
    const height = (logo.height / logo.width) * width;
    page.drawImage(logo, { x: MARGIN, y: y - height, width, height });
  } else {
    // No logo uploaded: the site's bolt mark, drawn from the same path as the site's logo.
    const scale = logoHeight / 32;
    page.drawSvgPath("M16 2 5 13.5h10L7 30", { x: MARGIN, y, scale, borderColor: INK, borderWidth: 3.25 * scale, borderLineCap: 1 });
  }
  const contact = [look.phone, look.email, look.address, look.website].filter((line) => line.trim() !== "");
  let contactY = y - 8;
  for (const line of contact) {
    for (const part of wrap(line, regular, 9, 240)) {
      textRight(part, RIGHT, contactY, 9, regular, GREY);
      contactY -= 12 * f * sp;
    }
  }
  y = Math.min(y - logoHeight, contactY) - 28 * sp;

  textRight("INVOICE", RIGHT, y, 16, bold);
  const titleLines = wrap(look.title || look.businessName, bold, 16, 380);
  titleLines.forEach((line, index) => text(line, MARGIN, y - index * 19 * f, 16, bold));
  y -= (titleLines.length - 1) * 19 * f;
  if (document.headline) {
    y -= 15 * f;
    text(document.headline, MARGIN, y, 10, regular, GREY);
  }
  y -= 12 * f;
  rule(y);
  y -= 22 * sp;

  // --- Bill to and invoice facts ------------------------------------------------------------------
  const factsTop = y;
  text("BILL TO:", MARGIN, y, 8, bold, label);
  let billY = y;
  for (const line of wrap(document.billTo.name, bold, 13, 230)) {
    text(line, MARGIN + 52, billY - 2, 13, bold);
    billY -= 16 * f;
  }
  for (const line of document.billTo.lines) {
    for (const part of wrap(line, regular, 9, 230)) {
      text(part, MARGIN + 52, billY, 9, regular, GREY);
      billY -= 12 * f * sp;
    }
  }
  const facts: Array<[string, string]> = [
    ["NUMBER:", document.number],
    ...(document.poNumber ? ([["PO NUMBER:", document.poNumber]] as Array<[string, string]>) : []),
    ["DATE:", document.date],
    ["DUE DATE:", document.due],
    ...(document.terms ? ([["TERMS:", document.terms]] as Array<[string, string]>) : []),
  ];
  let factY = factsTop;
  for (const [name, value] of facts) {
    textRight(name, RIGHT - 92, factY, 8, bold, label);
    textRight(value, RIGHT, factY, 9);
    factY -= 13 * f * sp;
  }
  y = Math.min(billY, factY) - 14 * sp;

  // --- Lines --------------------------------------------------------------------------------------
  tableHeader();
  for (const row of document.rows) {
    const title = wrap(row.title, bold, 9.5, DESCRIPTION_WIDTH);
    const details = row.details.flatMap((detail) => wrap(detail, regular, 8, DESCRIPTION_WIDTH));
    const height = (16 * f + title.length * 12 * f + details.length * 10 * f) * sp + 6;
    let rowY = y - 16 * f * sp;
    textRight(String(row.quantity), QTY_RIGHT, rowY, 9);
    textRight(row.unitCents === null ? "" : formatCents(row.unitCents), UNIT_RIGHT, rowY, 9);
    textRight(row.amountCents === null ? "" : row.amountCents < 0 ? `-${formatCents(-row.amountCents)}` : formatCents(row.amountCents), RIGHT, rowY, 9);
    for (const line of title) {
      text(line, MARGIN, rowY, 9.5, bold);
      rowY -= 12 * f * sp;
    }
    for (const line of details) {
      text(line, MARGIN, rowY + 1, 8, regular, GREY);
      rowY -= 10 * f * sp;
    }
    y -= height;
    rule(y);
  }
  // The number of pieces in the whole order, under the Quantity column.
  if (document.pieces > 0) {
    const at = y - 15 * f * sp;
    textRight("TOTAL PIECES:", QTY_RIGHT - 40, at, 8.5, bold);
    textRight(String(document.pieces), QTY_RIGHT, at, 9, bold);
    y -= 22 * f * sp;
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
  y -= 26 * sp;
  for (const [name, value] of totalsRows) {
    textRight(name, RIGHT - 80, y, 9, bold);
    textRight(value, RIGHT, y, 9);
    y -= 14 * f * sp;
  }
  y -= 10;
  const barTop = y;
  const barHeight = 30 * f;
  const barLeft = WIDTH - 282;
  page.drawRectangle({ x: barLeft, y: barTop - barHeight, width: WIDTH - barLeft, height: barHeight, color: INK });
  text("BALANCE DUE", barLeft + 18, barTop - barHeight + 11 * f, 11, bold, WHITE);
  textRight(formatCents(document.balanceCents), RIGHT, barTop - barHeight + 11 * f, 11, bold, WHITE);

  if (document.status === "paid") {
    page.drawRectangle({ x: MARGIN, y: barTop - 34, width: 92 * f, height: 34, borderColor: INK, borderWidth: 3 });
    text("PAID", MARGIN + 18, barTop - 25, 20, bold);
  } else if (document.status === "void") {
    text("VOID", MARGIN, barTop - 25, 20, bold, GREY);
  } else if (options.payUrl) {
    text("Click here to pay online:", MARGIN, barTop - 4, 8, bold);
    band(MARGIN, barTop - 32, 92, 22);
    text("Pay now", MARGIN + 25, barTop - 25, 10, bold, onAccent);
    payLink = [MARGIN, barTop - 32, MARGIN + 92, barTop - 10];
  }
  y = barTop - barHeight - 30 * sp;

  const paragraph = (heading: string, body: string) => {
    const lines = wrap(body, regular, 8.5, RIGHT - MARGIN);
    text(heading, MARGIN, y, 9.5, bold);
    y -= 14 * f * sp;
    for (const line of lines) {
      text(line, MARGIN, y, 8.5, regular, GREY);
      y -= 11 * f * sp;
    }
    y -= 12 * sp;
  };
  if (document.notes) paragraph("Notes", document.notes);
  if (look.terms.trim() !== "") paragraph("Terms and conditions", look.terms.trim());

  // --- Footer, at the foot of the page --------------------------------------------------------------
  // The drawing's height: at least a full A4 page, so a short invoice keeps its size with room below.
  const drawn = Math.max(HEIGHT, TALL - y + 8 + MARGIN);
  const bottom = TALL - drawn;
  const thanks = pdfSafe(look.phone ? `Thank you for your order. Questions? Text us at ${look.phone}.` : "Thank you for your order.");
  page.drawText(thanks, { x: (WIDTH - regular.widthOfTextAtSize(thanks, 8)) / 2, y: bottom + MARGIN - 16, size: 8, font: regular, color: GREY });

  // --- One A4 page --------------------------------------------------------------------------------
  // A longer invoice is shrunk evenly until it fits, and centred across the page.
  const scale = fitScale(drawn);
  const shift = (WIDTH - WIDTH * scale) / 2;
  page.setSize(WIDTH, HEIGHT);
  page.translateContent(0, -bottom);
  page.scaleContent(scale, scale);
  page.translateContent(shift, 0);
  if (payLink && options.payUrl) {
    const [x1, y1, x2, y2] = payLink;
    linkArea(pdf, page, [shift + x1 * scale, (y1 - bottom) * scale, shift + x2 * scale, (y2 - bottom) * scale], options.payUrl);
  }

  return pdf.save();
}

/** How much an invoice drawn `height` points tall is shrunk to fit one A4 page (1 when it already fits). */
export function fitScale(height: number): number {
  return Math.min(1, HEIGHT / height);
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
  const [settings, logo] = await Promise.all([getInvoiceSettings(), getInvoiceLogo()]);
  const bytes = await invoicePdf(document, { payUrl: invoice.status === "open" ? invoice.stripe_url : null, look: settings.look, logo });
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="Invoice-${document.number.replace(/[^A-Za-z0-9-]/g, "")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
