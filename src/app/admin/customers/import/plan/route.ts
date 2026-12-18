import { z } from "zod";

import { MAX_IMPORT_CUSTOMERS, matchCandidate } from "@/domain/customer-import";
import { listAttachments } from "@/server/attachments";
import { isAdmin } from "@/server/auth";
import { listCustomers } from "@/server/invoice-db";

import { fromThisSite } from "../guard";

export const runtime = "nodejs";

const text = (max: number) => z.string().max(max).nullable();
const bodySchema = z.object({
  candidates: z
    .array(z.object({ key: z.string().max(200), current: text(170), name: text(80), company: text(80), email: text(120), phone: text(30) }))
    .min(1)
    .max(MAX_IMPORT_CUSTOMERS),
});

/** The preview: says which customers are already here and which would be added. Saves nothing. */
export async function POST(request: Request): Promise<Response> {
  if (!(await isAdmin())) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!fromThisSite(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "The spreadsheet could not be read." }, { status: 400 });

  const customers = await listCustomers();
  const matches = body.data.candidates.map((candidate) => {
    const match = matchCandidate(candidate, customers);
    const badEmail = match.customerId === null && match.status !== "blocked" && !z.email().safeParse(candidate.email).success;
    return { key: candidate.key, ...(badEmail ? { status: "blocked" as const, customerId: null, message: "The email address is not valid" } : match) };
  });
  const files = await listAttachments("customer", matches.flatMap((match) => match.customerId ?? []));
  return Response.json({
    matches: matches.map((match) => ({
      ...match,
      files: files.filter((file) => file.owner_id === match.customerId).map((file) => ({ name: file.file_name, size: file.size })),
    })),
  });
}
