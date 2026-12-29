import { getInvoiceLogo } from "@/server/invoice-settings";

/**
 * The logo printed on invoices (uploaded on the Customize screen). Public, because the customer's invoice
 * page shows it. The address carries ?v=<last change>, so it can be cached for long.
 */
export async function GET(): Promise<Response> {
  const logo = await getInvoiceLogo();
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(logo.bytes), {
    headers: {
      "Content-Type": logo.type,
      "Cache-Control": "public, max-age=31536000, immutable",
      "Content-Disposition": "inline",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
