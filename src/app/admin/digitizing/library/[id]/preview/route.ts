import { NextResponse } from "next/server";
import { z } from "zod";

import { getAttachment } from "@/server/attachments";
import { isAdmin } from "@/server/auth";

import { drawing } from "../../../drawing";

export const runtime = "nodejs";

/** A drawing of a DST in the design library. The office only. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  if (!(await isAdmin())) return new NextResponse("Sign in first", { status: 401 });
  const id = z.uuid().safeParse((await context.params).id);
  return drawing(id.success ? await getAttachment(id.data) : null);
}
