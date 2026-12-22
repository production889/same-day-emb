"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";

import { instagramUsername } from "@/domain/customer-profile";
import { dialable } from "@/domain/follow-up";
import { findMentions } from "@/domain/mentions";
import { takeInvoiceCommand } from "@/domain/text-invoice";
import { MAX_TEXT_PICTURES } from "@/domain/text-pictures";
import { imageType } from "@/server/agent-api";
import { requireAdmin, requireStaff, type CurrentUser } from "@/server/auth";
import { addCustomerForPhone, linkPhone, unlinkPhone } from "@/server/customer-links";
import { agentStatus, runAgentForPhone, setAgentOn, startAgentSession } from "@/server/sms-agent";
import { contextForPhone, markThreadRead } from "@/server/sms-db";
import { addNote, finishTag, listTaggable, mayOpenConversation, personKey, reopenTag } from "@/server/team-notes";
import { draftInvoiceFromTexts } from "@/server/text-invoice";
import { drawWantedMockups } from "@/server/text-mockups";
import { textCustomer, type OutgoingPicture, type TextResult } from "@/server/texting";

import { RESULTS } from "./results";

/** Sends what staff wrote. They are taking over: if the AI was answering this customer, it stops. */
async function sendFromStaff(phone: string, body: string, pictures: OutgoingPicture[], kind: "reply" | "new-text", sentBy: string): Promise<{ result: TextResult; paused: boolean }> {
  const paused = (await agentStatus(phone)) === "answering";
  if (paused) await setAgentOn(phone, false, "owner");
  const context = await contextForPhone(phone);
  return { result: await textCustomer({ phone, body, pictures, kind, sentBy, quoteId: context.quoteId, invoiceId: context.invoiceId }), paused };
}

/** Makes the draft invoice staff asked for with "@invoice", and says where to go next. */
async function invoicePath(phone: string, sent: boolean): Promise<string> {
  const draft = await draftInvoiceFromTexts(phone);
  if (draft.result === "created" || draft.result === "existing") return `/admin/invoices/${draft.id}?notice=${draft.result === "created" ? "from-texts" : "from-texts-existing"}`;
  return `/admin/texts?phone=${encodeURIComponent(phone)}&text=${sent ? "sent-" : ""}invoice-${draft.result}`;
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
  const user = await requireAdmin();
  const to = (formData.get("to") ?? "").toString().trim().slice(0, 80);
  const body = bodyFrom(formData);
  const phone = /\p{L}/u.test(to) ? null : dialable(to);
  if (phone === null) return { error: "Pick a customer, or type a mobile number with area code.", to, body };
  const pictures = await picturesFrom(formData);
  if (pictures === null) return { error: RESULTS.picture ?? null, to, body };
  const command = takeInvoiceCommand(body);
  if (command.body === "" && pictures.length === 0) {
    if (command.invoice) redirect(await invoicePath(phone, false));
    return { error: RESULTS.empty ?? null, to, body };
  }
  const { result, paused } = await sendFromStaff(phone, command.body, pictures, "new-text", user.name);
  if (result !== "sent") return { error: RESULTS[result] ?? null, to, body };
  if (command.invoice) redirect(await invoicePath(phone, true));
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}&text=sent${paused ? "&ai=paused" : ""}`);
}

const conversationPath = (user: CurrentUser, phone: string) => `/admin/${user.role === "production" ? "inbox" : "texts"}?phone=${encodeURIComponent(phone)}`;

/**
 * Sends a reply from the Texts tab, or from production staff in a conversation they are tagged in. "@invoice"
 * is taken out of the text, and once the rest is sent a draft invoice is made from the conversation.
 */
export async function replyTextAction(formData: FormData): Promise<void> {
  const user = await requireStaff();
  const phone = phoneFrom(formData);
  if (!(await mayOpenConversation(user, phone))) redirect("/admin/inbox");
  const back = conversationPath(user, phone);
  const { body, invoice } = takeInvoiceCommand(bodyFrom(formData));
  if (invoice && user.role === "production") redirect(`${back}&text=invoice-office`);
  const pictures = await picturesFrom(formData);
  if (pictures === null) redirect(`${back}&text=picture`);
  if (body === "" && pictures.length === 0) redirect(invoice ? await invoicePath(phone, false) : `${back}&text=empty`);
  const { result, paused } = await sendFromStaff(phone, body, pictures, "reply", user.name);
  // Production staff answered it, so it no longer waits for the front office.
  if (result === "sent" && user.role === "production") await markThreadRead(phone);
  if (result === "sent" && invoice) redirect(await invoicePath(phone, true));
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
    after(() => drawWantedMockups(phone));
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

/** Links this conversation to a customer staff picked. */
export async function linkCustomerAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const phone = phoneFrom(formData);
  const customerId = z.uuid().safeParse(formData.get("customer"));
  const linked = customerId.success && (await linkPhone(phone, customerId.data));
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}${linked ? "&profile=linked" : "&link=1"}`);
}

export async function unlinkCustomerAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const phone = phoneFrom(formData);
  await unlinkPhone(phone);
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}&profile=unlinked`);
}

export interface AddCustomerState {
  error: string | null;
  name: string;
  company: string;
  email: string;
  instagram: string;
}

/** Adds a customer from a conversation. If something is wrong, staff keep what they typed and see why. */
export async function addCustomerAction(_previous: AddCustomerState, formData: FormData): Promise<AddCustomerState> {
  await requireAdmin();
  const phone = phoneFrom(formData);
  const text = (name: string, max: number) => (formData.get(name) ?? "").toString().replace(/\s+/g, " ").trim().slice(0, max);
  const typed = { name: text("name", 80), company: text("company", 80), email: text("email", 120).toLowerCase(), instagram: text("instagram", 120) };
  if (typed.name === "" && typed.company === "") return { error: "Add a name or a company.", ...typed };
  if (typed.email !== "" && !z.email().safeParse(typed.email).success) return { error: "That email address doesn't look right.", ...typed };
  const instagram = typed.instagram === "" ? null : instagramUsername(typed.instagram);
  if (typed.instagram !== "" && instagram === null) return { error: "That Instagram username doesn't look right. Use the name only, like @sameday.", ...typed };
  await addCustomerForPhone(phone, { name: typed.name || null, company: typed.company || null, email: typed.email || null, instagram });
  redirect(`/admin/texts?phone=${encodeURIComponent(phone)}&profile=linked`);
}

const MAX_NOTE = 1000;

export interface NoteState {
  error: string | null;
}

/** Saves an internal note and tags whoever is named in it with an @. Sends nothing to the customer. */
export async function addNoteAction(_previous: NoteState, formData: FormData): Promise<NoteState> {
  const user = await requireStaff();
  const phone = phoneFrom(formData);
  if (!(await mayOpenConversation(user, phone))) redirect("/admin/inbox");
  const body = (formData.get("note") ?? "").toString().replace(/\r/g, "").trim().slice(0, MAX_NOTE);
  if (body === "") return { error: "Write a note first." };
  const me = personKey(user);
  const mentions = findMentions(body, await listTaggable());
  const tag = mentions.keys.filter((key) => key !== me);
  await addNote({ phone, body, author: me, authorName: user.name, tag });
  redirect(`${conversationPath(user, phone)}&note=${mentions.unknown.length > 0 ? "unknown" : tag.length > 0 ? "tagged" : "saved"}`);
}

/** Marks a tag done. Production staff can finish only their own; the owner and front office can finish anyone's. */
export async function finishTagAction(formData: FormData): Promise<void> {
  const user = await requireStaff();
  const phone = phoneFrom(formData);
  const me = personKey(user);
  const person = user.role === "production" ? me : (formData.get("person") ?? me).toString();
  await finishTag(phone, person, { key: me, name: user.name });
  redirect(user.role === "production" ? "/admin/inbox?notice=done" : conversationPath(user, phone));
}

/** Opens a conversation again that this person marked done themselves. */
export async function reopenTagAction(formData: FormData): Promise<void> {
  const user = await requireStaff();
  const phone = phoneFrom(formData);
  redirect((await reopenTag(phone, personKey(user))) ? conversationPath(user, phone) : "/admin/inbox");
}
