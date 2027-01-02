import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { US_STATES, addressLines } from "@/domain/address";
import { requireAdmin } from "@/server/auth";
import { customerAddress, customerPlaces, listCustomers } from "@/server/invoice-db";
import { AdminShell } from "../admin-shell";
import { DecoCustomersListing } from "../deco/customers-listing";
import { backOfficeView } from "../view";


export const metadata: Metadata = { title: "Customers" };
export const dynamic = "force-dynamic";

/** Every customer, with where they are: counts by state and city, then the list. */
export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdmin();
  const [customers, places, view, params] = await Promise.all([listCustomers(), customerPlaces(), backOfficeView(), searchParams]);
  if (view === "deco") {
    return (
      <AdminShell active="customers">
        <DecoCustomersListing customers={customers} places={places} query={(params.q ?? "").trim().slice(0, 80)} />
      </AdminShell>
    );
  }
  const top = places.states[0]?.total ?? 0;

  return (
    <AdminShell active="customers">
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <h1 className="display-type text-title">Customers</h1>
      <p className="mt-2 text-slate">
        {customers.length} customers. {places.withoutAddress} without an address yet.
      </p>


      <Link href="/admin/customers/import" className={`mt-5 ${buttonVariants({ size: "md", variant: "outline" })}`}>
        Import files from a folder
      </Link>

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <section aria-labelledby="states-heading" className="rounded-2xl border border-line bg-charcoal p-6">
          <h2 id="states-heading" className="font-semibold">
            By state
          </h2>
          {places.states.length === 0 ? (
            <p className="mt-2 text-sm text-slate">No addresses yet. They fill in as you add billing addresses.</p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {places.states.map((row) => (
                <li key={row.state} className="grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3 text-sm">
                  <span className="truncate">{US_STATES[row.state] ?? row.state}</span>
                  <meter min={0} max={top} value={row.total} className="h-2 w-full" aria-label={`${row.total} customers`} />
                  <span className="text-right font-semibold">{row.total}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="cities-heading" className="rounded-2xl border border-line bg-charcoal p-6">
          <h2 id="cities-heading" className="font-semibold">
            Top cities
          </h2>
          {places.cities.length === 0 ? (
            <p className="mt-2 text-sm text-slate">No cities yet.</p>
          ) : (
            <ul className="mt-3 flex max-h-80 flex-col gap-1.5 overflow-y-auto text-sm">
              {places.cities.map((row) => (
                <li key={`${row.city}-${row.state}`} className="flex justify-between gap-3">
                  <span>
                    {row.city}
                    {row.state ? `, ${row.state}` : ""}
                  </span>
                  <span className="font-semibold">{row.total}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-charcoal">
        <div className="min-w-[48rem]">
          <div className="grid grid-cols-[1.4fr_1.4fr_1.6fr_0.6fr] gap-4 border-b border-line px-6 py-3.5 text-xs font-semibold tracking-wider text-slate uppercase">
            <span>Customer</span>
            <span>Contact</span>
            <span>Billing address</span>
            <span>Action</span>
          </div>
          {customers.length === 0 ? (
            <p className="px-6 py-10 text-slate">No customers yet.</p>
          ) : (
            customers.map((customer) => {
              const lines = addressLines(customerAddress(customer));
              return (
                <div key={customer.id} className="grid grid-cols-[1.4fr_1.4fr_1.6fr_0.6fr] items-center gap-4 border-b border-line px-6 py-4 last:border-b-0">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{customer.name ?? "No name"}</p>
                    {customer.company ? <p className="truncate text-sm text-slate">{customer.company}</p> : null}
                  </div>
                  <div className="min-w-0 text-sm">
                    <p className="truncate">{customer.email ?? "No email"}</p>
                    {customer.phone ? <p className="truncate text-slate">{customer.phone}</p> : null}
                  </div>
                  <div className="min-w-0 text-sm">{lines.length ? lines.map((line) => <p key={line} className="truncate">{line}</p>) : <p className="text-slate">Not on file</p>}</div>
                  <div>
                    <Link href={`/admin/customers/${customer.id}`} className={buttonVariants({ size: "md", variant: "outline" })}>
                      Edit
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
    </AdminShell>
  );
}
