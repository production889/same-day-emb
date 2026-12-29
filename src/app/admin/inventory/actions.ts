"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { COUNT_REASONS, LIMITS, parseQty, readInventoryInput, type InventoryInput } from "@/domain/inventory";
import { requireAdmin } from "@/server/auth";
import { addInventoryItem, setInventoryCount, setInventoryRemoved, updateInventoryItem } from "@/server/inventory-db";

const text = (formData: FormData, name: string, max = 200): string => (formData.get(name) ?? "").toString().slice(0, max);
const note = (formData: FormData): string | null => text(formData, "note", LIMITS.notes).replace(/\s+/g, " ").trim() || null;

function typed(formData: FormData): InventoryInput {
  return {
    category: text(formData, "category"),
    style: text(formData, "style"),
    brand: text(formData, "brand"),
    color: text(formData, "color"),
    size: text(formData, "size"),
    qty: text(formData, "qty", 20),
    condition: text(formData, "condition", 20),
    location: text(formData, "location"),
    useFor: text(formData, "useFor"),
    notes: text(formData, "notes", LIMITS.notes + 50),
    flagged: formData.get("flagged") === "on",
  };
}

/** Where to go back to: the list with its filters, or one item's page. Anything else goes to the list. */
function backTo(formData: FormData): string {
  const back = text(formData, "back", 300);
  return /^\/admin\/inventory(\/[0-9a-f-]{36})?(\?[\w=&%.+-]*)?$/i.test(back) ? back : "/admin/inventory";
}
const withParam = (path: string, param: string) => `${path}${path.includes("?") ? "&" : "?"}${param}`;

/** Adds one row, like one line of the count sheet, then offers the same item again for the next size. */
export async function addItemAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const read = readInventoryInput(typed(formData));
  if ("problem" in read) redirect(`/admin/inventory?error=${read.problem}&form=add#add`);
  const id = await addInventoryItem(read.fields);
  redirect(`/admin/inventory?notice=added&like=${id}#add`);
}

export async function saveItemAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/inventory");
  const read = readInventoryInput(typed(formData));
  if ("problem" in read) redirect(`/admin/inventory/${id.data}?error=${read.problem}`);
  const saved = await updateInventoryItem(id.data, read.fields);
  redirect(saved ? `/admin/inventory/${id.data}?notice=saved` : `/admin/inventory/${id.data}?error=removed`);
}

/** A new count for one row, from the list or the item's page, with why it changed. */
export async function setCountAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const back = backTo(formData);
  const id = z.uuid().safeParse(formData.get("id"));
  const qty = parseQty(text(formData, "qty", 20));
  const reason = z.enum(COUNT_REASONS).safeParse(formData.get("reason") ?? "recounted");
  if (!id.success || qty === null || !reason.success) redirect(withParam(back, "error=qty"));
  const result = await setInventoryCount(id.data, qty, reason.data, note(formData));
  if (result === "missing") redirect(withParam(back, "error=removed"));
  const notice = `notice=${result === "same" ? "count-same" : "count-saved"}`;
  // From the list, come back to the same row (on a phone it's far down the page) and mark it saved there.
  redirect(back.startsWith("/admin/inventory/") ? withParam(back, notice) : `${withParam(back, `${notice}&saved=${id.data}`)}#item-${id.data}`);
}

export async function removeItemAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/inventory");
  await setInventoryRemoved(id.data, true, note(formData));
  redirect(`/admin/inventory/${id.data}?notice=removed`);
}

export async function restoreItemAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/inventory");
  await setInventoryRemoved(id.data, false, null);
  redirect(`/admin/inventory/${id.data}?notice=restored`);
}
