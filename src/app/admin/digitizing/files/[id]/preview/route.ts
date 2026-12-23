import { NextResponse } from "next/server";
import { z } from "zod";

import { currentUser } from "@/server/auth";
import { getOrderFile } from "@/server/digitizing-db";

import { drawing } from "../../../drawing";

export const runtime = "nodejs";

/** A drawing of a DST on a digitizing order, for the office and the digitizer it was sent to. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await currentUser();
  if (user === null) return new NextResponse("Sign in first", { status: 401 });
  const id = z.uuid().safeParse((await context.params).id);
  return drawing(id.success ? await getOrderFile(id.data) : null);
}
