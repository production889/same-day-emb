"use server";

import { redirect } from "next/navigation";

import { dialable } from "@/domain/follow-up";
import { MAX_TEXT_PICTURES } from "@/domain/text-pictures";
import { imageType } from "@/server/agent-api";
import { requireAdmin } from "@/server/auth";
import { agentStatus, runAgentForPhone, setAgentOn, startAgentSession } from "@/server/sms-agent";
import { contextForPhone } from "@/server/sms-db";
import { textCustomer, type OutgoingPicture, type TextResult } from "@/server/texting";

import { RESULTS } from "./results";

/** Sends what staff wrote. They are taking over: if the AI was answering this customer, it stops. */
async function sendFromStaff(phone: string, body: string, pictures: OutgoingPicture[], kind: "reply" | "new-text"): Promise<{ result: TextResult; paused: boolean }> {
  const paused = (await agentStatus(phone)) === "answering";
  if (paused) await setAgentOn(phone, false, "owner");
  const context = await contextForPhone(phone);
  return { result: await textCustomer({ phone, body, pictures, kind, quoteId: context.quoteId, invoiceId: context.invoiceId }), paused };
}

const bodyFrom = (formData: FormData) => (formData.get("body") ?? "").toString().replace(/\r/g, "").trim().slice(0, 600);

/** The pictures on the form, or null when one isn't a PNG or JPG (judged by its contents) or there are too many. */
async function picturesFrom(formData: FormData): Promise<OutgoingPicture[] | null> {
  const files = formData.getAll("pictures").filter((entry): entry is File => typeof entry !== "string" && entry.size > 0);
  if (files.length > MAX_TEXT_PICTURES) return null;
  const pictures: OutgoingPicture[] = [];
  for (const file of files) {
    const bytes = Buffer.from(await file.arrayBuffer());
    const contentType = imageType(bytes);
    if (contentType !== "image/png" && contentType !== "image/jpeg") return null;
    pictures.push({ name: file.name, contentType, bytes });
  }
  return pictures;
}

export interface NewTextState {
  error: string | null;
  to: string;
  body: string;
}

/** Starts a text to any number from the Texts tab. If it isn't sent, staff keep what they wrote and see why. */
export async function newTextAction(_previous: NewTextState, formData: FormData): Promise<NewTextState> {
  await requireAdmin();
  const to = (formData.get("to") ?? "").toString().trim().slice(0, 80);
  const body = bodyFrom(formData);
  const phone = /\p{L}/u.test(to) ? null : dialable(to);
  if (phone === null) return { error: "Pick a customer, or type a mobile number with area code.", to, body };
  const pictures = await picturesFrom(formData);
  if (pictures === null) return { error: RESULTS.picture ?? null, to, body };
  if (body === "" && pictures.length === 0) return { error: RESULTS.empty ?? null, to, body };
  const { result, paused } = await sendFromStaff(phone, body, pictures, "new-text");
  if (result !== "sent") return { error: RESULTS[result] ?? null, to, body };
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}&text=sent${paused ? "&ai=paused" : ""}`);
}

/** Sends a reply from the Texts tab. */
export async function replyTextAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const phone = dialable((formData.get("phone") ?? "").toString());
  if (phone === null) redirect("/admin/texts");
  const back = `/admin/texts?phone=${encodeURIComponent(phone)}`;
  const body = bodyFrom(formData);
  const pictures = await picturesFrom(formData);
  if (pictures === null) redirect(`${back}&text=picture`);
  if (body === "" && pictures.length === 0) redirect(`${back}&text=empty`);
  const { result, paused } = await sendFromStaff(phone, body, pictures, "reply");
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
