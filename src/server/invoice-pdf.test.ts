import { describe, expect, it, vi } from "vitest";

import { invoiceDocument } from "@/domain/invoice-document";
import { sampleSource } from "@/domain/invoice-document.test";

vi.mock("server-only", () => ({}));

describe("the invoice PDF", () => {
  it("keeps text the built-in PDF fonts can draw", async () => {
    const { pdfSafe } = await import("./invoice-pdf");
    expect(pdfSafe("30 × “Navy” polos — José’s order 🧵")).toBe('30 x "Navy" polos - José\'s order ?');
  });

  it("wraps long text to the width given", async () => {
    const { wrap } = await import("./invoice-pdf");
    const font = { widthOfTextAtSize: (text: string) => text.length };
    expect(wrap("one two three four", font, 1, 9)).toEqual(["one two", "three", "four"]);
  });

  it("fits an invoice of any length on one A4 page", async () => {
    const { invoicePdf, fitScale, WIDTH, HEIGHT } = await import("./invoice-pdf");
    expect(fitScale(HEIGHT / 2)).toBe(1);
    expect(fitScale(HEIGHT * 2)).toBe(0.5);
    const { PDFDocument } = await import("pdf-lib");
    for (const length of [1, 30, 120]) {
      const items = Array.from({ length }, (_, index) => ({ kind: "item" as const, description: `Hoodie, design ${index + 1}`, style: "Independent SS4500", quantity: 2, unitCents: 3000, priceSource: "staff" as const, fromEmail: false }));
      const loaded = await PDFDocument.load(await invoicePdf(invoiceDocument(sampleSource({ items })), { payUrl: "https://example.test/i/abc" }));
      expect(loaded.getPageCount()).toBe(1);
      const size = loaded.getPage(0).getSize();
      expect([Math.round(size.width), Math.round(size.height)]).toEqual([Math.round(WIDTH), Math.round(HEIGHT)]);
      // 595 x 842 points is 210 x 297 mm.
      expect(Math.round((size.width / 72) * 25.4)).toBe(210);
      expect(Math.round((size.height / 72) * 25.4)).toBe(297);
    }
  });

  it("makes a PDF", async () => {
    const { invoicePdf } = await import("./invoice-pdf");
    const many = Array.from({ length: 30 }, (_, index) => ({ kind: "item" as const, description: `Hoodie, design ${index + 1}`, style: "Independent SS4500", quantity: 2, unitCents: 3000, priceSource: "staff" as const, fromEmail: false }));
    const bytes = await invoicePdf(invoiceDocument(sampleSource({ items: many })), { payUrl: "https://example.test/i/abc" });
    expect(Buffer.from(bytes.slice(0, 5)).toString("latin1")).toBe("%PDF-");
    if (process.env.SAVE_SAMPLE_PDF) {
      const { writeFile } = await import("node:fs/promises");
      const { defaultLook } = await import("@/domain/invoice-look");
      const look = {
        ...defaultLook({ name: "Sample Shop", phone: "909-555-0100", address: "100 Main St, San Bernardino, CA 92401" }),
        title: "Sample Owner | Sample Shop",
        email: "orders@example.test",
        website: "example.test",
        terms: "Payment terms:\nA deposit is required to begin production.\n\nFinal payment:\nAll balances must be paid in full before items are released.",
        color: "#dc2626",
        gradient: true,
      };
      const source = sampleSource({ headline: "Spring uniforms", po_number: "PO-7781" });
      await writeFile(process.env.SAVE_SAMPLE_PDF, await invoicePdf(invoiceDocument(source), { payUrl: "https://example.test/i/abc", look }));
    }
  });
});
