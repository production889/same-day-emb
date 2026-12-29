import { z } from "zod";

import { PART_BYTES } from "@/domain/files";
import { currentUser } from "@/server/auth";
import { saveOrderUploadPart } from "@/server/digitizing-db";

import { UPLOAD_PROBLEMS } from "../../../upload-messages";
import { guard, refuse } from "../guard";

export const runtime = "nodejs";

/** Keeps one part of a file: the request body is its bytes, ?part= its place, from 0. */
export async function PUT(request: Request, context: { params: Promise<{ id: string; uploadId: string }> }): Promise<Response> {
  const user = await currentUser();
  if (user === null) return refuse("Sign in first.", 401);
  const order = await guard(request, user, context.params);
  if (order instanceof Response) return order;
  const uploadId = z.uuid().safeParse((await context.params).uploadId);
  if (!uploadId.success) return refuse(UPLOAD_PROBLEMS.gone, 404);
  const part = z.string().regex(/^\d{1,3}$/).safeParse(new URL(request.url).searchParams.get("part"));
  if (!part.success) return refuse("Bad upload.", 400);
  if (Number(request.headers.get("content-length") ?? 0) > PART_BYTES) return refuse("Bad upload.", 413);
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.byteLength > PART_BYTES) return refuse("Bad upload.", 413);
  const result = await saveOrderUploadPart(order.id, uploadId.data, Number(part.data), bytes);
  if (result === "saved") return Response.json({ saved: true });
  if (result === "wrong-size") return refuse("Bad upload.", 400);
  return refuse(UPLOAD_PROBLEMS[result as keyof typeof UPLOAD_PROBLEMS] ?? "Bad upload.", result === "not-found" || result === "gone" ? 404 : 400);
}
