import { z } from "zod";

import { checkNameAndSize } from "@/domain/files";
import { OWNER_TYPES, ownerExists, startUpload } from "@/server/attachments";
import { isAdmin } from "@/server/auth";

import { fromThisSite } from "../../customers/import/guard";
import { PROBLEMS } from "../messages";

export const runtime = "nodejs";

const startSchema = z.object({
  ownerType: z.enum(OWNER_TYPES),
  ownerId: z.uuid(),
  fileName: z.string().min(1).max(500),
  size: z.number().int().min(0),
  customerCanSee: z.boolean(),
});

/** Starts one file that the page then sends in parts to uploads/[id], because Vercel refuses large requests. */
export async function POST(request: Request): Promise<Response> {
  if (!(await isAdmin())) return Response.json({ error: "Sign in first." }, { status: 401 });
  if (!fromThisSite(request)) return Response.json({ error: "Forbidden." }, { status: 403 });
  const sent = startSchema.safeParse(await request.json().catch(() => null));
  if (!sent.success) return Response.json({ error: "Bad upload." }, { status: 400 });
  const checked = checkNameAndSize(sent.data.fileName, sent.data.size);
  if (typeof checked === "string") return Response.json({ error: PROBLEMS[checked] }, { status: 400 });
  if (!(await ownerExists(sent.data.ownerType, sent.data.ownerId))) return Response.json({ error: "This page's record is no longer here." }, { status: 404 });
  return Response.json({ id: await startUpload({ ...sent.data, fileName: checked.fileName }) });
}
