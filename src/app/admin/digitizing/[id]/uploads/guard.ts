import { z } from "zod";

import { isOfficeRole } from "@/domain/staff";
import type { CurrentUser } from "@/server/auth";

import { fromThisSite } from "../../../customers/import/guard";

export const refuse = (error: string, status: number) => Response.json({ error }, { status });

/**
 * The checks every step of an upload in parts makes after sign-in: the office or a digitizer, sent from
 * this site's own page, and an order id. Whether the order is theirs is checked in
 * digitizing-db.ts. Answers in JSON rather than sending the page elsewhere, because the page reads it.
 */
export async function guard(request: Request, user: CurrentUser, params: Promise<{ id: string }>): Promise<{ id: string } | Response> {
  if (!isOfficeRole(user.role) && user.role !== "digitizer") return refuse("Forbidden.", 403);
  if (!fromThisSite(request)) return refuse("Forbidden.", 403);
  const id = z.uuid().safeParse((await params).id);
  return id.success ? { id: id.data } : refuse("Not found.", 404);
}
