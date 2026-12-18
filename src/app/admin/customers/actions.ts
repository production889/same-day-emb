"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { readAddress } from "@/domain/address";
import { instagramUsername } from "@/domain/customer-profile";
import { dialable } from "@/domain/follow-up";
import { requireAdmin } from "@/server/auth";
import { setCustomerInstagram } from "@/server/customer-links";
import { getCustomer, updateCustomer, updateCustomerAddress } from "@/server/invoice-db";
import { updateStripeCustomer } from "@/server/stripe-invoices";

import { addressFromForm } from "../address-fields";

const text = (formData: FormData, name: string, max: number): string => (formData.get(name) ?? "").toString().replace(/\s+/g, " ").trim().slice(0, max);
const orNull = (value: string): string | null => (value === "" ? null : value);

/**
 * Saves a customer's details and billing address. If the customer is in Stripe, Stripe gets them too, for
 * invoices made from now on. A Stripe invoice already finalized keeps the details it was made with.
 */
export async function saveCustomerAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = z.uuid().safeParse(formData.get("id"));
  if (!id.success) redirect("/admin/customers");
  const invoiceId = z.uuid().safeParse(formData.get("invoice"));
  // The text conversation staff came from, so the page can lead back to it.
  const from = dialable(text(formData, "from", 30));
  const back = `/admin/customers/${id.data}${invoiceId.success ? `?invoice=${invoiceId.data}&` : from ? `?phone=${encodeURIComponent(from)}&` : "?"}`;
  const email = text(formData, "email", 120).toLowerCase();
  if (email !== "" && !z.email().safeParse(email).success) redirect(`${back}error=email`);
  const typedInstagram = text(formData, "instagram", 120);
  const instagram = typedInstagram === "" ? null : instagramUsername(typedInstagram);
  if (typedInstagram !== "" && instagram === null) redirect(`${back}error=instagram`);
  const address = readAddress(addressFromForm(formData));
  if (address === "bad-state" || address === "bad-zip") redirect(`${back}error=${address}`);
  const details = { name: orNull(text(formData, "name", 80)), company: orNull(text(formData, "company", 80)), email: orNull(email), phone: orNull(text(formData, "phone", 30)) };
  if (!(await updateCustomer(id.data, details))) redirect(`${back}error=email-taken`);
  await updateCustomerAddress(id.data, address);
  await setCustomerInstagram(id.data, instagram);

  const saved = await getCustomer(id.data);
  let stripe = "";
  if (saved?.stripe_customer_id) {
    try {
      await updateStripeCustomer(saved.stripe_customer_id, {
        customer_name: saved.name,
        customer_company: saved.company,
        customer_email: saved.email,
        customer_phone: saved.phone,
        customer_address_line1: saved.address_line1,
        customer_address_line2: saved.address_line2,
        customer_city: saved.city,
        customer_state: saved.state,
        customer_postal_code: saved.postal_code,
      });
    } catch (error) {
      console.error("could not update the customer in Stripe:", error instanceof Error ? error.message : "unknown error");
      stripe = "&stripe=failed";
    }
  }
  redirect(invoiceId.success ? `/admin/invoices/${invoiceId.data}?notice=customer-saved${stripe}` : `${back}notice=saved${stripe}`);
}
