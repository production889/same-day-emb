import { z } from "zod";

import { MAX_FILES_PER_UPLOAD, checkFile } from "@/domain/files";
import { ownerExists } from "@/server/attachments";
import { isAdmin } from "@/server/auth";
import { attachOnce } from "@/server/customer-import";
import { findOrCreateCustomer } from "@/server/invoice-db";

import { fromThisSite } from "../guard";

export const runtime = "nodejs";

const text = (max: number) => z.string().trim().max(max).nullable();
const customerSchema = z.union([
  z.object({ id: z.uuid() }),
  z.object({ name: text(80), company: text(80), email: z.email().max(120), phone: text(30) }),
]);

/**
 * Saves one batch of files for one customer, adding the customer first if needed. A customer already
 * here keeps their details as they are. Nothing is sent to the customer, to Stripe or to anyone else.
 */
export async function POST(request: Request): Promise<Response> {
  if (!(await isAdmin())) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!fromThisSite(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const form = await request.formData().catch(() => null);
  let sent: unknown = null;
  try {
    sent = JSON.parse(String(form?.get("customer") ?? ""));
  } catch {
    // Left as null: refused below.
  }
  const customer = customerSchema.safeParse(sent);
  const files = (form?.getAll("files") ?? []).filter((entry): entry is File => typeof entry !== "string");
  if (!customer.success || files.length === 0 || files.length > MAX_FILES_PER_UPLOAD) return Response.json({ error: "Bad upload." }, { status: 400 });

  const accepted = [];
  const refusedFiles: string[] = [];
  for (const file of files) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = checkFile(file.name, bytes);
    if (typeof result === "string") refusedFiles.push(file.name);
    else accepted.push({ ...result, bytes });
  }
  // Checked before adding anyone, so a batch of bad files never leaves an empty customer behind.
  if (accepted.length === 0) return Response.json({ customerId: null, added: 0, alreadyThere: 0, refused: refusedFiles });

  const details = customer.data;
  if ("id" in details && !(await ownerExists("customer", details.id))) return Response.json({ error: "That customer is no longer here." }, { status: 404 });
  const customerId = "id" in details ? details.id : await findOrCreateCustomer({ ...details, email: details.email.toLowerCase() });
  let added = 0;
  for (const file of accepted) if (await attachOnce(customerId, file)) added += 1;
  return Response.json({ customerId, added, alreadyThere: accepted.length - added, refused: refusedFiles });
}
