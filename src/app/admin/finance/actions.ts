"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { isListedTask } from "@/domain/finance-calendar";
import { businessToday } from "@/domain/pricing";
import { requireOwner } from "@/server/auth";
import { setFinanceTaskDone } from "@/server/finance-db";
import { disconnectQuickBooks } from "@/server/quickbooks";

const field = (formData: FormData, name: string) => (formData.get(name) ?? "").toString().trim().slice(0, 40);

/** Ticks a to-do item on the Finance tab, or unticks it. */
export async function setFinanceTaskAction(formData: FormData): Promise<void> {
  const user = await requireOwner();
  const key = field(formData, "key");
  const period = field(formData, "period");
  const done = formData.get("done") === "true";
  if (isListedTask(businessToday(), key, period)) await setFinanceTaskDone(key, period, done, user.name);
  revalidatePath("/admin/finance");
}

/** Stops Same Day OS reading QuickBooks. Nothing in QuickBooks changes. */
export async function disconnectQuickBooksAction(): Promise<void> {
  await requireOwner();
  await disconnectQuickBooks();
  redirect("/admin/finance?quickbooks=disconnected");
}
