"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { MAX_IMPORT_BYTES } from "@/domain/inventory-import";
import { requireAdmin } from "@/server/auth";
import { discardImport, previewImport, saveImport, undoImport } from "@/server/inventory-import-db";

/** Reads the chosen file (or pasted text) and shows what it would do. Nothing is saved to the shelves here. */
export async function previewImportAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const file = formData.get("file");
  const pasted = (formData.get("text") ?? "").toString();
  let text = pasted;
  let name: string | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_IMPORT_BYTES) redirect("/admin/inventory/import?error=too-big");
    try {
      // fatal: bytes that aren't UTF-8 are refused, never swapped for a replacement character.
      text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
    } catch {
      redirect("/admin/inventory/import?error=not-utf8");
    }
    name = file.name || null;
  } else if (pasted.length > MAX_IMPORT_BYTES) {
    redirect("/admin/inventory/import?error=too-big");
  }
  const result = await previewImport(name ?? "pasted text", text);
  if ("problem" in result) redirect(`/admin/inventory/import?error=${result.problem}`);
  redirect(`/admin/inventory/import/${result.id}`);
}

const count = z.coerce.number().int().min(0);

/** Saves a preview's ready rows, all or none, after the person ticks that they checked it. */
export async function saveImportAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/inventory/import");
  const back = `/admin/inventory/import/${id.data}`;
  const rows = count.safeParse(formData.get("rows"));
  const pieces = count.safeParse(formData.get("pieces"));
  if (formData.get("checked") !== "on") redirect(`${back}?error=not-checked`);
  if (!rows.success || !pieces.success) redirect(`${back}?error=counts-differ`);
  const result = await saveImport(id.data, { rows: rows.data, pieces: pieces.data });
  redirect(result === "saved" ? `${back}?notice=saved` : `${back}?error=${result}`);
}

export async function discardImportAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/inventory/import");
  const discarded = await discardImport(id.data);
  redirect(`/admin/inventory/import/${id.data}?${discarded ? "notice=discarded" : "error=closed"}`);
}

export async function undoImportAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/inventory/import");
  if (formData.get("confirm") !== "on") redirect(`/admin/inventory/import/${id.data}?error=not-confirmed`);
  const result = await undoImport(id.data);
  redirect(`/admin/inventory/import/${id.data}?${result === "undone" ? "notice=undone" : `error=${result}`}`);
}
