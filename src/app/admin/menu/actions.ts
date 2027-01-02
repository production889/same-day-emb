"use server";

import { revalidatePath } from "next/cache";

import { cleanOrder, isDefaultOrder } from "@/domain/nav-order";
import { currentUser } from "@/server/auth";
import { clearNavOrder, saveNavOrder } from "@/server/nav-preferences";

import { defaultNavItems } from "../nav-items";

export interface ArrangeResult {
  ok: boolean;
}

/** Every back office page draws the sidebar, so redraw them all. */
function redrawSidebar(): void {
  revalidatePath("/admin", "layout");
}

/**
 * Saves the signed-in person's sidebar order; signed out, it does nothing. It only reorders: names the person
 * does not have are dropped, and any of theirs left out keep their default place. Nobody can change another
 * person's order.
 */
export async function saveNavOrderAction(sections: unknown): Promise<ArrangeResult> {
  const user = await currentUser();
  if (user === null) return { ok: false };
  try {
    const defaults = (await defaultNavItems(user, { counts: false })).map((item) => item.section);
    const order = cleanOrder(sections, defaults);
    // A full default order is the same as no preference: store nothing, so later changes to the default reach this person.
    if (isDefaultOrder(order, defaults)) await clearNavOrder(user);
    else await saveNavOrder(user, order);
  } catch (error) {
    console.error("sidebar order could not be saved:", error instanceof Error ? error.name : "unknown error");
    return { ok: false };
  }
  redrawSidebar();
  return { ok: true };
}

/** Puts the signed-in person's sidebar back in the default order. */
export async function resetNavOrderAction(): Promise<ArrangeResult> {
  const user = await currentUser();
  if (user === null) return { ok: false };
  try {
    await clearNavOrder(user);
  } catch (error) {
    console.error("sidebar order could not be reset:", error instanceof Error ? error.name : "unknown error");
    return { ok: false };
  }
  redrawSidebar();
  return { ok: true };
}
