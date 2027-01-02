"use server";

import { revalidatePath } from "next/cache";

import { parseBackOfficeView } from "@/domain/back-office-view";
import { currentUser } from "@/server/auth";
import { saveBackOfficeView } from "@/server/view-preferences";

/**
 * Switches the signed-in person's own back office look; signed out, it does nothing. It changes only how
 * pages look for that person: nobody can change another person's view, and no page opens that was closed.
 */
export async function setBackOfficeViewAction(formData: FormData): Promise<void> {
  const user = await currentUser();
  if (user === null) return;
  try {
    await saveBackOfficeView(user, parseBackOfficeView(formData.get("view")));
  } catch (error) {
    console.error("back office view could not be saved:", error instanceof Error ? error.name : "unknown error");
    return;
  }
  revalidatePath("/admin", "layout");
}
