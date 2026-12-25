import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { paymentReminderText } from "@/domain/payment-reminder";
import { requireAdmin } from "@/server/auth";
import { getInvoice } from "@/server/invoice-db";
import { invoiceToRemind } from "@/server/invoicing";
import { greetingName } from "@/server/texting";
import { isTwilioConfigured } from "@/server/twilio";

import { calendarDay } from "../../../format";
import { ReminderComposer } from "./composer";
import { AdminShell } from "../../../admin-shell";

export const metadata: Metadata = { title: "Payment reminder" };
export const dynamic = "force-dynamic";

const TEXT_NOTICES: Record<string, string> = {
  off: "Texting isn't set up yet, so no text was sent.",
  "no-phone": "That isn't a mobile number we can text. Check it and try again.",
  "opted-out": "This customer replied STOP to texts, so no text was sent.",
  failed: "The text didn't go through. Try again in a minute.",
  "bad-body": "The message is empty or too long.",
};

/** "2026-12-10" reads as a date; anything else (the customer's own words) is used as written. */
const neededBy = (deadline: string | null) => (deadline === null ? null : /^\d{4}-\d{2}-\d{2}$/.test(deadline) ? calendarDay(deadline) : deadline);

/** Drafts a text asking the customer to pay an invoice that is finalized and not paid. */
export default async function PaymentReminderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ text?: string }> }) {
  await requireAdmin();
  const id = z.uuid().safeParse((await params).id);
  const found = id.success ? await getInvoice(id.data) : null;
  if (found === null) notFound();
  const invoice = await invoiceToRemind(found.id);
  const { text } = await searchParams;

  return (
    <AdminShell active="invoices">
    <div className="mx-auto max-w-2xl px-5 py-8 md:px-8 lg:py-10">
      <Link href="/admin/invoices" className="text-sm font-semibold text-slate hover:text-lime">
        ← All invoices
      </Link>
      <h1 className="mt-4 text-2xl font-semibold tracking-tight md:text-3xl">Payment reminder</h1>
      {invoice === null ? (
        <p className="mt-4 text-slate">
          Invoice {found.number} isn&apos;t waiting for payment, so there is nothing to remind about.{" "}
          <Link href={`/admin/invoices/${found.id}`} className="font-semibold text-lime hover:underline">
            Open the invoice
          </Link>
        </p>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate">
            Invoice {invoice.number} · {invoice.customer_name ?? "No name on file"}. The wording is made from the invoice. Change anything before you send.
          </p>
          {text && TEXT_NOTICES[text] ? (
            <p role="alert" className="mt-4 font-semibold text-notice">
              {TEXT_NOTICES[text]}
            </p>
          ) : null}
          <ReminderComposer
            invoiceId={invoice.id}
            phone={invoice.customer_phone ?? ""}
            textingOn={isTwilioConfigured()}
            draft={paymentReminderText({
              firstName: greetingName(invoice.customer_name),
              number: invoice.stripe_number ?? invoice.number,
              items: invoice.items,
              totalCents: invoice.total_cents,
              neededBy: neededBy(invoice.deadline),
              payUrl: invoice.stripe_url ?? "",
            })}
          />
        </>
      )}
    </div>
    </AdminShell>
  );
}
