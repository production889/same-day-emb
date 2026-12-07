"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { removeAttachment } from "@/server/attachments";
import { requireAdmin } from "@/server/auth";

import { ownerPage } from "./where";

/** Staff remove a file they attached. */
export async function removeAttachmentAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin");
  if (formData.get("confirm") !== "yes") redirect("/admin");
  const removed = await removeAttachment(id.data);
  redirect(removed ? `${ownerPage(removed.owner_type, removed.owner_id)}?files=removed#files` : "/admin");
}
