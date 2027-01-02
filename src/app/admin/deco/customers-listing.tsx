import Link from "next/link";
import { FolderInput } from "lucide-react";

import { US_STATES, addressLines } from "@/domain/address";
import { matchesCustomer } from "@/domain/customer-filter";
import { customerAddress, type CustomerRow } from "@/server/invoice-db";

import { DecoSheet, DecoActions, DecoFooter } from "./listing";

const FORM_ID = "deco-customer-filters";

/**
 * The customer list laid out like Business Hub's Customers listing: one tab, a table with a filter row, and the
 * customer actions Same Day OS has (importing files) in the panel on the right, with where customers are below it.
 */
export function DecoCustomersListing({
  customers,
  query,
  places,
}: {
  customers: readonly CustomerRow[];
  query: string;
  places: { states: Array<{ state: string; total: number }>; cities: Array<{ city: string; state: string | null; total: number }>; withoutAddress: number };
}) {
  const shown = customers.filter((customer) => matchesCustomer(customer, query));
  return (
    <div className="deco-page">
      <div className="min-w-0">
        <h1 className="sr-only">Customers</h1>
        <nav aria-label="Customer lists">
          <ul className="deco-tabs">
            <li>
              <Link href="/admin/customers" aria-current="page" className="deco-tab">
                All customers <span className="tabular-nums">({customers.length})</span>
              </Link>
            </li>
          </ul>
        </nav>
        <form id={FORM_ID} method="get" action="/admin/customers" role="search" aria-label="Filter customers" />
        <DecoSheet label="Customers table">
          <table className="deco-table min-w-[52rem]">
            <caption className="sr-only">Customers</caption>
            <thead>
              <tr>
                <th scope="col">Customer</th>
                <th scope="col">Company</th>
                <th scope="col">Email</th>
                <th scope="col">Phone</th>
                <th scope="col">Billing address</th>
                <th scope="col">
                  <span className="sr-only">Edit</span>
                </th>
              </tr>
              <tr className="deco-filter-row">
                <th colSpan={4}>
                  <label>
                    <span className="sr-only">Filter by name, company, email or phone</span>
                    <input type="search" name="q" form={FORM_ID} defaultValue={query} maxLength={80} autoComplete="off" placeholder="Name, company, email or phone" className="deco-input" />
                  </label>
                </th>
                <th />
                <th>
                  <button type="submit" form={FORM_ID} className="deco-button w-full justify-center">
                    Search
                  </button>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center">
                    {customers.length === 0 ? "No customers yet." : "No customers match this filter."}
                  </td>
                </tr>
              ) : (
                shown.map((customer) => {
                  const lines = addressLines(customerAddress(customer));
                  const name = customer.name ?? "No name";
                  return (
                    <tr key={customer.id}>
                      <td>
                        <Link href={`/admin/customers/${customer.id}`} className="deco-link">
                          {name}
                        </Link>
                      </td>
                      <td>{customer.company ?? ""}</td>
                      <td className="break-all">{customer.email ?? "No email"}</td>
                      <td className="whitespace-nowrap">{customer.phone ?? ""}</td>
                      <td className="text-sm">{lines.length ? lines.map((line) => <p key={line}>{line}</p>) : <span className="text-slate">Not on file</span>}</td>
                      <td className="text-center">
                        <Link href={`/admin/customers/${customer.id}`} className="deco-link" aria-label={`Edit ${name}`}>
                          Edit
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
          <DecoFooter shown={shown.length} total={customers.length} noun="customers">
            {query ? (
              <Link href="/admin/customers" className="deco-link">
                Clear filter
              </Link>
            ) : (
              `${places.withoutAddress} without an address yet.`
            )}
          </DecoFooter>
        </DecoSheet>
      </div>
      <div className="deco-side-col flex flex-col gap-4">
        <DecoActions title="Customer actions">
          <ul>
            <li>
              <Link href="/admin/customers/import">
                <FolderInput aria-hidden="true" className="size-4 text-slate" />
                Import files from a folder
              </Link>
            </li>
          </ul>
        </DecoActions>
        <DecoActions title="By state">
          {places.states.length === 0 ? (
            <p className="text-slate">No addresses yet.</p>
          ) : (
            <ul className="text-sm">
              {places.states.map((row) => (
                <li key={row.state} className="flex justify-between gap-3 px-3.5 py-1">
                  <span>{US_STATES[row.state] ?? row.state}</span>
                  <span className="font-semibold tabular-nums">{row.total}</span>
                </li>
              ))}
            </ul>
          )}
        </DecoActions>
        <DecoActions title="Top cities">
          {places.cities.length === 0 ? (
            <p className="text-slate">No cities yet.</p>
          ) : (
            <ul className="max-h-80 overflow-y-auto text-sm">
              {places.cities.map((row) => (
                <li key={`${row.city}-${row.state}`} className="flex justify-between gap-3 px-3.5 py-1">
                  <span>
                    {row.city}
                    {row.state ? `, ${row.state}` : ""}
                  </span>
                  <span className="font-semibold tabular-nums">{row.total}</span>
                </li>
              ))}
            </ul>
          )}
        </DecoActions>
      </div>
    </div>
  );
}
