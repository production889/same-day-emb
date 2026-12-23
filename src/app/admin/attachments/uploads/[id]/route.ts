import { z } from "zod";

import { PART_BYTES } from "@/domain/files";
import { finishUpload, savePart } from "@/server/attachments";
import { isAdmin } from "@/server/auth";

import { fromThisSite } from "../../../customers/import/guard";
import { PROBLEMS } from "../../messages";

export const runtime = "nodejs";

type Context = { params: Promise<{ id: string }> };

const refuse = (error: string, status: number) => Response.json({ error }, { status });
const GONE = "The upload ran out of time. Try again.";

async function uploadId(request: Request, context: Context): Promise<string | Response> {
  if (!(await isAdmin())) return refuse("Sign in first.", 401);
  if (!fromThisSite(request)) return refuse("Forbidden.", 403);
  const id = z.uuid().safeParse((await context.params).id);
  return id.success ? id.data : refuse(GONE, 404);
}

/** Keeps one part of a file: the request body is its bytes, ?part= its place, from 0. */
export async function PUT(request: Request, context: Context): Promise<Response> {
  const id = await uploadId(request, context);
  if (typeof id !== "string") return id;
  const part = z.string().regex(/^\d{1,3}$/).safeParse(new URL(request.url).searchParams.get("part"));
  if (!part.success) return refuse("Bad upload.", 400);
  if (Number(request.headers.get("content-length") ?? 0) > PART_BYTES) return refuse("Bad upload.", 413);
  const result = await savePart(id, Number(part.data), new Uint8Array(await request.arrayBuffer()));
  if (result === "missing") return refuse(GONE, 404);
  return result === "saved" ? Response.json({ saved: true }) : refuse("Bad upload.", 400);
}

/** All parts are in: checks the file and adds it to the invoice, quote or customer. */
export async function POST(request: Request, context: Context): Promise<Response> {
  const id = await uploadId(request, context);
  if (typeof id !== "string") return id;
  const result = await finishUpload(id);
  if (result === "added") return Response.json({ added: true });
  if (result === "missing") return refuse(GONE, 404);
  if (result === "incomplete") return refuse("Part of the file did not arrive. Try again.", 409);
  return refuse(PROBLEMS[result], 400);
}
