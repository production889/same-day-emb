import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin } from "@/server/auth";
import { listAttachments } from "@/server/attachments";
import { customerAddress, getCustomer } from "@/server/invoice-db";

import { AddressFields } from "../../address-fields";
import { FilesSection } from "../../attachments/files-section";
import { saveCustomerAction } from "../actions";

export const metadata: Metadata = { title: "Customer" };
export const dynamic = "force-dynamic";

const fieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";

const ERRORS: Record<string, string> = {
  email: "That email address doesn't look right.",
  "email-taken": "Another customer already has that email address.",
  "bad-state": "That state isn't a US state. Pick it from the list.",
  "bad-zip": "That ZIP code doesn't look right. Use 5 digits, like 92408.",
};

/** Edit a customer's details and billing address. */
export default async function CustomerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ invoice?: string; error?: string; notice?: string; stripe?: string; files?: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const customer = id.success ? await getCustomer(id.data) : null;
  if (customer === null) notFound();
  const { invoice, error, notice, stripe, files: filesResult } = await searchParams;
  const files = await listAttachments("customer", [customer.id]);
  const invoiceId = z.uuid().safeParse(invoice);

  return (
    <div className="mx-auto max-w-3xl px-5 py-12 md:px-8">
      <Link href={invoiceId.success ? `/admin/invoices/${invoiceId.data}` : "/admin/customers"} className="text-sm font-semibold text-slate hover:text-lime">
        ← {invoiceId.success ? "Back to the invoice" : "All customers"}
      </Link>
      <h1 className="display-type mt-4 text-title">{customer.name ?? customer.company ?? customer.email ?? "Customer"}</h1>
      {error && ERRORS[error] ? (
        <p role="alert" className="mt-4 font-semibold text-danger">
          {ERRORS[error]}
        </p>
      ) : null}
      {notice === "saved" ? (
        <p role="status" className="mt-4 font-semibold text-lime">
          Saved.
        </p>
      ) : null}
      {stripe === "failed" ? (
        <p role="alert" className="mt-2 font-semibold text-notice">
          Saved here, but Stripe didn&apos;t take the update. Save again in a minute.
        </p>
      ) : null}

      <form action={saveCustomerAction} className="mt-6 flex flex-col gap-4 rounded-2xl border border-line bg-charcoal p-6">
        <input type="hidden" name="id" value={customer.id} />
        {invoiceId.success ? <input type="hidden" name="invoice" value={invoiceId.data} /> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            Name
            <Input name="name" maxLength={80} defaultValue={customer.name ?? ""} autoComplete="off" className={fieldClass} />
          </label>
          <label className={labelClass}>
            Company (optional)
            <Input name="company" maxLength={80} defaultValue={customer.company ?? ""} autoComplete="off" className={fieldClass} />
          </label>
          <label className={labelClass}>
            Email
            <Input name="email" type="email" maxLength={120} defaultValue={customer.email ?? ""} autoComplete="off" className={fieldClass} />
          </label>
          <label className={labelClass}>
            Phone
            <Input name="phone" type="tel" maxLength={30} defaultValue={customer.phone ?? ""} autoComplete="off" className={fieldClass} />
          </label>
        </div>
        <AddressFields address={customerAddress(customer)} />
        <Button type="submit" size="md" className="self-start">
          Save customer
        </Button>
        <p className="text-sm text-slate">
          Changes apply to this customer everywhere in Same Day OS{customer.stripe_customer_id ? " and in Stripe, for invoices made from now on. An invoice already finalized in Stripe keeps the details it was made with" : ""}.
        </p>
      </form>

      <div className="mt-6">
        <FilesSection ownerType="customer" ownerId={customer.id} files={files} result={filesResult} />
      </div>
    </div>
  );
}
