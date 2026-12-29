import { z } from "zod";

import { currentUser } from "@/server/auth";
import { finishOrderUpload } from "@/server/digitizing-db";

import { UPLOAD_PROBLEMS } from "../../../upload-messages";
import { guard, refuse } from "../guard";

export const runtime = "nodejs";

const doneSchema = z.object({
  purpose: z.enum(["artwork", "design"]),
  ids: z.array(z.uuid()).max(50),
  note: z.string().max(5000).optional(),
});

/** Every file of the upload is in: checks them and adds them to the order, all or none. Answers with where to go next. */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }): Promise<Response> {
  const user = await currentUser();
  if (user === null) return refuse("Sign in first.", 401);
  const order = await guard(request, user, context.params);
  if (order instanceof Response) return order;
  const sent = doneSchema.safeParse(await request.json().catch(() => null));
  if (!sent.success) return refuse("Bad upload.", 400);
  const design = sent.data.purpose === "design";
  const note = design ? (sent.data.note ?? "").replace(/\r\n/g, "\n").trim().slice(0, 2000) || null : null;
  const { result, fileName } = await finishOrderUpload(order.id, sent.data.purpose, sent.data.ids, note);
  const back = (query: string) => Response.json({ location: `/admin/digitizing/${order.id}?${query}` });
  if (result === "ok") return back(`notice=${design ? "submitted" : "artwork"}`);
  if (result === "ok-not-emailed") return back("notice=submitted&email=failed");
  const message = UPLOAD_PROBLEMS[result];
  const status = result === "not-found" || result === "gone" ? 404 : result === "not-allowed" || result === "incomplete" ? 409 : 400;
  return refuse(fileName ? `${fileName}: ${message}` : message, status);
}
