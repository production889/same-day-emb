import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireAdmin } from "@/server/auth";
import { findCustomers } from "@/server/digitizing-db";

import { AdminShell } from "../../admin-shell";
import { createOrderAction, createSampleOrderAction } from "../actions";

export const metadata: Metadata = { title: "New digitizing order" };
export const dynamic = "force-dynamic";

/** Picks the customer a new order is for, or starts a sample with no customer. Embroidery quotes get their orders on their own. */
export default async function NewOrderPage({ searchParams }: { searchParams: Promise<{ q?: string; error?: string }> }) {
  await requireAdmin();
  const params = await searchParams;
  const words = (params.q ?? "").trim().slice(0, 100);
  const customers = words === "" ? [] : await findCustomers(words);

  return (
    <AdminShell active="digitizing">
      <div className="mx-auto max-w-3xl px-5 py-8 md:px-8 lg:py-10">
        <Link href="/admin/digitizing" className="text-sm font-medium text-slate hover:text-foreground">
          ← Digitizing
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">New digitizing order</h1>
        <p className="mt-2 text-sm text-slate">Embroidery quotes get an order on their own once the logo is due. Use this for a customer without a quote, or for a sample with no customer. For a second logo on a quote, start from the quote.</p>
        {params.error === "title" ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger">
            Give the sample a name.
          </p>
        ) : params.error ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger">
            That quote or customer isn&apos;t available any more.
          </p>
        ) : null}
        <form method="get" className="mt-5 flex flex-wrap items-end gap-3">
          <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-sm text-slate">
            Find the customer
            <Input name="q" type="search" defaultValue={words} maxLength={100} placeholder="Name, company or email" className="h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground" />
          </label>
          <Button type="submit" size="md" variant="secondary">
            Search
          </Button>
        </form>
        {words !== "" && customers.length === 0 ? <p className="mt-6 text-sm text-slate">No customer matches “{words}”.</p> : null}
        {customers.length > 0 ? (
          <ul className="mt-6 flex flex-col divide-y divide-line rounded-xl border border-line bg-charcoal">
            {customers.map((customer) => (
              <li key={customer.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{customer.company || customer.name || customer.email || "No name"}</p>
                  <p className="truncate text-sm text-slate">{[customer.company ? customer.name : null, customer.email].filter(Boolean).join(" · ")}</p>
                </div>
                <form action={createOrderAction}>
                  <input type="hidden" name="customerId" value={customer.id} />
                  <Button type="submit" size="md" variant="outline">
                    Start order
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
        <section aria-labelledby="sample-heading" className="mt-10 border-t border-line pt-8">
          <h2 id="sample-heading" className="text-lg font-semibold">
            Sample, no customer
          </h2>
          <p className="mt-1 text-sm text-slate">For a sample run. The finished design stays on the order instead of going on a quote or customer.</p>
          <form action={createSampleOrderAction} className="mt-4 flex flex-wrap items-end gap-3">
            <label className="flex min-w-60 flex-1 flex-col gap-1.5 text-sm text-slate">
              Design name
              <Input name="title" required maxLength={120} placeholder="What the digitizer will see" className="h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground" />
            </label>
            <Button type="submit" size="md" variant="outline">
              Start sample order
            </Button>
          </form>
        </section>
      </div>
    </AdminShell>
  );
}
