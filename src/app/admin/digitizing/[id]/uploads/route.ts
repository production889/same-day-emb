import { z } from "zod";

import { currentUser } from "@/server/auth";
import { startOrderUpload } from "@/server/digitizing-db";

import { UPLOAD_PROBLEMS } from "../../upload-messages";
import { guard, refuse } from "./guard";

export const runtime = "nodejs";

const startSchema = z.object({
  purpose: z.enum(["artwork", "design"]),
  fileName: z.string().min(1).max(500),
  size: z.number().int().min(0),
});

/** Starts one file that the page then sends in parts to uploads/[uploadId], because Vercel refuses large requests. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await currentUser();
  if (user === null) return refuse("Sign in first.", 401);
  const order = await guard(request, user, context.params);
  if (order instanceof Response) return order;
  const sent = startSchema.safeParse(await request.json().catch(() => null));
  if (!sent.success) return refuse("Bad upload.", 400);
  const started = await startOrderUpload(order.id, sent.data.purpose, sent.data.fileName, sent.data.size);
  if ("uploadId" in started) return Response.json({ id: started.uploadId });
  const status = started.result === "not-found" ? 404 : started.result === "not-allowed" ? 409 : 400;
  return refuse(UPLOAD_PROBLEMS[started.result as keyof typeof UPLOAD_PROBLEMS] ?? "Bad upload.", status);
}
