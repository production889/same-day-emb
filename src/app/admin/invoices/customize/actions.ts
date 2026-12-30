"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { MAX_LOGO_BYTES, logoType, readLookForm } from "@/domain/invoice-look";
import { requireAdmin } from "@/server/auth";
import { getInvoiceSettings, saveInvoiceLogo, saveInvoiceLook } from "@/server/invoice-settings";

/**
 * Every invoice view shows the saved look. Pages the browser already holds (for its Back button) were
 * drawn with the old one, so clear them.
 */
function showEverywhere(): void {
  revalidatePath("/", "layout");
}

/** Where to go back to: the Customize screen, still showing the invoice it was opened from. */
function back(formData: FormData, result: string): string {
  const invoice = z.uuid().safeParse(formData.get("invoice"));
  const tab = z.enum(["logo", "color", "info"]).safeParse(formData.get("tab"));
  const query = new URLSearchParams({ ...(invoice.success ? { invoice: invoice.data } : {}), ...(tab.success ? { tab: tab.data } : {}), result });
  return `/admin/invoices/customize?${query.toString()}`;
}

/** Saves how every invoice looks. It changes no amount on any invoice. */
export async function saveInvoiceLookAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const { look } = await getInvoiceSettings();
  await saveInvoiceLook(readLookForm(formData, look));
  showEverywhere();
  redirect(back(formData, "saved"));
}

/** Stores the logo printed on invoices: a PNG or JPEG of up to 1 MB, recognized by its bytes. */
export async function saveInvoiceLogoAction(formData: FormData): Promise<void> {
  await requireAdmin();
  if (formData.get("remove") === "yes") {
    await saveInvoiceLogo(null);
    showEverywhere();
    redirect(back(formData, "logo-removed"));
  }
  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) redirect(back(formData, "logo-missing"));
  if (file.size > MAX_LOGO_BYTES) redirect(back(formData, "logo-big"));
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = logoType(bytes);
  if (type === null) redirect(back(formData, "logo-type"));
  await saveInvoiceLogo({ bytes: Buffer.from(bytes), type });
  showEverywhere();
  redirect(back(formData, "logo-saved"));
}
