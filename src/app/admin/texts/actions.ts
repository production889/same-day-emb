"use server";

import { redirect } from "next/navigation";

import { dialable } from "@/domain/follow-up";
import { requireAdmin } from "@/server/auth";
import { contextForPhone } from "@/server/sms-db";
import { textCustomer } from "@/server/texting";

/** Sends a reply from the Texts tab. */
export async function replyTextAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const phone = dialable((formData.get("phone") ?? "").toString());
  if (phone === null) redirect("/admin/texts");
  const back = `/admin/texts?phone=${encodeURIComponent(phone)}`;
  const body = (formData.get("body") ?? "").toString().replace(/\r/g, "").trim().slice(0, 600);
  if (body === "") redirect(`${back}&text=empty`);
  const context = await contextForPhone(phone);
  const result = await textCustomer({ phone, body, kind: "reply", quoteId: context.quoteId, invoiceId: context.invoiceId });
  redirect(`${back}&text=${result}`);
}
