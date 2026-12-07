"use server";

import { redirect } from "next/navigation";

import { dialable } from "@/domain/follow-up";
import { requireAdmin } from "@/server/auth";
import { agentStatus, runAgentForPhone, setAgentOn, startAgentSession } from "@/server/sms-agent";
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
  // The owner is taking over: the AI stops answering this customer.
  const paused = (await agentStatus(phone)) === "answering";
  if (paused) await setAgentOn(phone, false, "owner");
  const context = await contextForPhone(phone);
  const result = await textCustomer({ phone, body, kind: "reply", quoteId: context.quoteId, invoiceId: context.invoiceId });
  redirect(`${back}&text=${result}${paused ? "&ai=paused" : ""}`);
}

const phoneFrom = (formData: FormData) => {
  const phone = dialable((formData.get("phone") ?? "").toString());
  if (phone === null) redirect("/admin/texts");
  return phone;
};

/** Stops the AI for this customer. */
export async function pauseAgentAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const phone = phoneFrom(formData);
  await setAgentOn(phone, false, "owner");
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}&ai=paused`);
}

/** Lets the AI carry on with this customer's open request, answering their last text if it is unanswered. */
export async function resumeAgentAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const phone = phoneFrom(formData);
  if ((await agentStatus(phone)) === "paused") {
    await setAgentOn(phone, true, null);
    await runAgentForPhone(phone);
  }
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}&ai=on`);
}

/** Starts a new request for this customer: the AI answers their next text. */
export async function startAgentAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const phone = phoneFrom(formData);
  if ((await agentStatus(phone)) !== "answering") await startAgentSession(phone, null);
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}&ai=started`);
}
