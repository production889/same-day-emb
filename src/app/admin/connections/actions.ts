"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { audit } from "@/server/assistant/audit";
import { revokeGrant } from "@/server/assistant/oauth";
import { requireAdmin } from "@/server/auth";

/** Disconnects an assistant: its tokens stop working at once. */
export async function revokeConnectionAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("grant"));
  if (id.success) {
    await revokeGrant(id.data);
    await audit({ caller: null, surface: "oauth", action: "revoke_connection", targetId: id.data, outcome: "ok" });
  }
  redirect("/admin/connections?notice=revoked");
}
