"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { parseInches } from "@/domain/digitizing";
import { LIBRARY_OWNER_ID } from "@/domain/files";
import { requireAdmin, requireDigitizing } from "@/server/auth";
import {
  addOrderNote,
  approveOrder,
  cancelOrder,
  copyArtwork,
  createOrder,
  moveDesign,
  removeDesignFile,
  renameDesign,
  removeArtwork,
  reopenOrder,
  requestChanges,
  reuseDesign,
  saveOrder,
  type OrderResult,
} from "@/server/digitizing-db";

const uuid = z.uuid();
const MAX_NOTE = 2000;

/** The order a form belongs to. A form without one goes back to the board. */
function orderId(formData: FormData): string {
  const id = uuid.safeParse(formData.get("orderId"));
  if (!id.success) redirect("/admin/digitizing");
  return id.data;
}

/** One line of text, or null when it's empty. */
const line = (formData: FormData, name: string, max = 120) => (formData.get(name) ?? "").toString().replace(/\s+/g, " ").trim().slice(0, max) || null;
const paragraph = (formData: FormData, name: string) => (formData.get(name) ?? "").toString().replace(/\r\n/g, "\n").trim().slice(0, MAX_NOTE) || null;

/** Back to the order, saying what happened: the action's own word when it worked, the reason when it didn't. */
function back(id: string, result: OrderResult, done: string): never {
  if (result === "ok") redirect(`/admin/digitizing/${id}?notice=${done}`);
  if (result === "ok-not-emailed") redirect(`/admin/digitizing/${id}?notice=${done}&email=failed`);
  redirect(`/admin/digitizing/${id}?error=${result}`);
}

/** A new order for a quote or a customer. */
export async function createOrderAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const quote = uuid.safeParse(formData.get("quoteId"));
  const customer = uuid.safeParse(formData.get("customerId"));
  const id = quote.success ? await createOrder({ quoteId: quote.data }) : customer.success ? await createOrder({ customerId: customer.data }) : null;
  redirect(id === null ? "/admin/digitizing/new?error=owner" : `/admin/digitizing/${id}`);
}

/** A sample: an order with no customer or quote, named by staff. */
export async function createSampleOrderAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const title = line(formData, "title");
  if (title === null) redirect("/admin/digitizing/new?error=title");
  const id = await createOrder({ sampleTitle: title });
  redirect(id === null ? "/admin/digitizing/new?error=owner" : `/admin/digitizing/${id}`);
}

/** Saves the order's details. The Send button also sends it to the digitizer. */
export async function saveOrderAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  const title = line(formData, "title");
  if (title === null) redirect(`/admin/digitizing/${id}?error=title`);
  const widthIn = parseInches((formData.get("width") ?? "").toString());
  const heightIn = parseInches((formData.get("height") ?? "").toString());
  if (widthIn === "bad" || heightIn === "bad") redirect(`/admin/digitizing/${id}?error=size`);
  const typedDue = (formData.get("due") ?? "").toString();
  const due = z.iso.date().safeParse(typedDue);
  if (typedDue !== "" && !due.success) redirect(`/admin/digitizing/${id}?error=due`);
  const digitizer = uuid.safeParse(formData.get("digitizerId"));
  const send = formData.get("intent") === "send";
  const result = await saveOrder(
    id,
    {
      digitizerId: digitizer.success ? digitizer.data : null,
      title,
      placement: line(formData, "placement"),
      garment: line(formData, "garment"),
      widthIn,
      heightIn,
      due: due.success ? due.data : null,
      instructions: paragraph(formData, "instructions"),
    },
    send,
  );
  back(id, result, send ? "sent" : "saved");
}

/** Copies files already on the quote or customer into the order's artwork. */
export async function copyArtworkAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  const chosen = formData.getAll("attachmentId").flatMap((value) => {
    const parsed = uuid.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
  if (chosen.length === 0) redirect(`/admin/digitizing/${id}?error=none`);
  back(id, await copyArtwork(id, chosen), "artwork");
}

export async function removeArtworkAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  const file = uuid.safeParse(formData.get("fileId"));
  back(id, file.success ? await removeArtwork(id, file.data) : "not-found", "removed");
}

/** A note from either side. */
export async function addNoteAction(formData: FormData): Promise<void> {
  await requireDigitizing();
  const id = orderId(formData);
  const body = paragraph(formData, "body");
  if (body === null) redirect(`/admin/digitizing/${id}?error=empty`);
  back(id, await addOrderNote(id, body), "noted");
}

export async function requestChangesAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  const body = paragraph(formData, "body");
  if (body === null) redirect(`/admin/digitizing/${id}?error=what`);
  back(id, await requestChanges(id, body), "revision");
}

export async function approveOrderAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  const version = z.coerce.number().int().positive().safeParse(formData.get("version"));
  back(id, version.success ? await approveOrder(id, version.data) : "not-found", "approved");
}

export async function cancelOrderAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  if (formData.get("confirm") !== "yes") redirect(`/admin/digitizing/${id}?error=confirm`);
  back(id, await cancelOrder(id), "cancelled");
}

export async function reopenOrderAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  back(id, await reopenOrder(id), "reopened");
}

export async function reuseDesignAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = orderId(formData);
  const design = uuid.safeParse(formData.get("attachmentId"));
  back(id, design.success ? await reuseDesign(id, design.data) : "not-found", "reused");
}

/** The design page a library form came from. A form without one goes back to the library. */
function designId(formData: FormData): string {
  const id = uuid.safeParse(formData.get("designId"));
  if (!id.success) redirect("/admin/digitizing/library");
  return id.data;
}

/** Renames every file of a library design, keeping their extensions. */
export async function renameDesignAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = designId(formData);
  const name = line(formData, "name", 100);
  if (name === null) redirect(`/admin/digitizing/library/${id}?error=name`);
  redirect(`/admin/digitizing/library/${id}?${(await renameDesign(id, name)) ? "notice=renamed" : "error=name"}`);
}

/** Moves a library design to another customer, or to the library alone. */
export async function moveDesignAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = designId(formData);
  const customer = uuid.safeParse(formData.get("customerId"));
  if (!customer.success) redirect(`/admin/digitizing/library/${id}?error=customer`);
  const result = await moveDesign(id, customer.data === LIBRARY_OWNER_ID ? null : customer.data);
  redirect(`/admin/digitizing/library/${id}?${result === "ok" ? "notice=moved" : `error=${result}`}`);
}

/** Removes one file of a library design, once the box is ticked. */
export async function removeDesignFileAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = designId(formData);
  const file = uuid.safeParse(formData.get("fileId"));
  if (!file.success || formData.get("confirm") !== "yes") redirect(`/admin/digitizing/library/${id}?error=confirm`);
  const { removed, next } = await removeDesignFile(file.data);
  if (!removed) redirect(`/admin/digitizing/library/${id}?error=not-found`);
  redirect(next === null ? "/admin/digitizing/library?notice=removed" : `/admin/digitizing/library/${next}?notice=file-removed`);
}
