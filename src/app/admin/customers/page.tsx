import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { US_STATES, addressLines } from "@/domain/address";
import { businessToday } from "@/domain/pricing";
import { requireAdmin } from "@/server/auth";
import { customerAddress, customerPlaces } from "@/server/invoice-db";
import { CUSTOMER_VIEWS, LIST_PAGE, searchCustomers, type ListedCustomer } from "@/server/list-search";

import { AdminShell } from "../admin-shell";
import { readLimit, shortMoment, standing } from "../invoices/invoice-list";
import { EmptyState, ListSearch, ListTabs, PageHeader, cardClass, listClass, listHref, pageClass } from "../page-ui";
import { LAST_ORDERS, LAST_ORDER_LABELS, SORTS, SORT_LABELS, VIEW_LABELS, isFiltered, readCustomerQuery } from "./customer-list";

export const metadata: Metadata = { title: "Customers" };
export const dynamic = "force-dynamic";

type Params = { q?: string; view?: string; last?: string; sort?: string; show?: string };

/** Every customer, with their latest order and what is open for them. Where they are is below the list. */
export default async function CustomersPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireAdmin();
  const params = await searchParams;
  const query = readCustomerQuery(params);
  const limit = readLimit(params.show, LIST_PAGE);
  const today = businessToday();
  const [{ customers, total, counts }, places] = await Promise.all([searchCustomers({ ...query, limit, today }), customerPlaces()]);

  const filtered = isFiltered(query);
  const narrowed = query.q !== "" || query.last !== "any";
  const words = (count: number) => `${count} customer${count === 1 ? "" : "s"}`;
  const tabHref = (view: string) => listHref("/admin/customers", { view: view === "all" ? null : view, q: query.q, last: query.last === "any" ? null : query.last, sort: query.sort === "action" ? null : query.sort });
  const clearHref = listHref("/admin/customers", { view: query.view === "all" ? null : query.view });

  return (
    <AdminShell active="customers">
      <div className={pageClass}>
        <PageHeader title="Customers" action={<ImportLink />}>
          Customers are added when you save an invoice or link a text conversation.
        </PageHeader>

        <ListTabs label="Customer lists" active={query.view} tabs={CUSTOMER_VIEWS.map((view) => ({ key: view, href: tabHref(view), label: VIEW_LABELS[view], count: counts[view] }))} />
        <ListSearch
          action="/admin/customers"
          label="Search and sort customers"
          placeholder="Name, company, email, phone or city"
          q={query.q}
          hidden={query.view === "all" ? {} : { view: query.view }}
          filters={[
            { name: "last", label: "Last order", value: query.last, options: LAST_ORDERS.map((last) => ({ value: last, label: LAST_ORDER_LABELS[last] })) },
            { name: "sort", label: "Sort by", value: query.sort, options: SORTS.map((sort) => ({ value: sort, label: SORT_LABELS[sort] })) },
          ]}
          clearHref={filtered ? clearHref : null}
        />

        {counts.all === 0 ? null : (
          <p className="mt-4 text-sm text-slate" aria-live="polite">
            {narrowed ? `${total} of ${words(counts[query.view])} match.` : `${words(total)}.`}
          </p>
        )}

        <div className="mt-3">
          {customers.length > 0 ? (
            <>
              <div aria-hidden="true" className={`${ROW} hidden pb-2 text-sm text-slate xl:grid`}>
                <span>Customer</span>
                <span>Contact</span>
                <span>Last order</span>
                <span>Open work</span>
                <span>Billing address</span>
              </div>
              <ul className={listClass}>
                {customers.map((customer) => (
                  <CustomerItem key={customer.id} customer={customer} today={today} />
                ))}
              </ul>
              {total > customers.length ? (
                <p className="mt-4 flex flex-wrap items-center gap-3 text-sm text-slate">
                  Showing {customers.length} of {total}.
                  {limit < LIST_PAGE * 10 ? (
                    <Link href={listHref("/admin/customers", { ...params, show: String(limit + LIST_PAGE) })} scroll={false} className={buttonVariants({ variant: "outline", size: "md" })}>
                      Show more
                    </Link>
                  ) : (
                    " Search to find the rest."
                  )}
                </p>
              ) : null}
            </>
          ) : counts.all === 0 ? (
            <EmptyState title="No customers yet" action={<ImportLink />}>
              They are added when you save an invoice. You can also import past files.
            </EmptyState>
          ) : narrowed ? (
            <EmptyState
              title="No customers match."
              action={
                <Link href={clearHref} className={buttonVariants({ variant: "outline", size: "md" })}>
                  Clear search and filters
                </Link>
              }
            >
              Try part of a name, a phone number, or another last order date.
            </EmptyState>
          ) : (
            <EmptyState
              title={{ all: "No customers yet", unpaid: "Nobody has an unpaid invoice", draft: "Nobody has a draft open", missing: "Nobody is missing details" }[query.view]}
              action={
                <Link href="/admin/customers" className={buttonVariants({ variant: "outline", size: "md" })}>
                  See all customers
                </Link>
              }
            />
          )}
        </div>

        <Places places={places} />
      </div>
    </AdminShell>
  );
}

const ImportLink = () => (
  <Link href="/admin/customers/import" className={buttonVariants({ size: "md", variant: "outline" })}>
    Import files from a folder
  </Link>
);

const ROW = "grid grid-cols-2 gap-x-6 gap-y-3 px-5 lg:grid-cols-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]";
const TONES = { late: "text-danger", notice: "text-notice", quiet: "text-slate" } as const;

function CustomerItem({ customer, today }: { customer: ListedCustomer; today: string }) {
  const lines = addressLines(customerAddress(customer));
  const goods = (customer.last_items ?? []).filter((item) => item.kind === "item");
  const work = customer.work ? { invoice: customer.work, ...standing(customer.work, today) } : null;
  return (
    <li className={`${ROW} items-start py-4 text-sm`}>
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <Link href={`/admin/customers/${customer.id}`} className="text-base font-semibold break-words hover:underline">
          {customer.name ?? customer.company ?? customer.email ?? "No name"}
        </Link>
        {customer.name && customer.company ? <p className="mt-0.5 break-words text-slate">{customer.company}</p> : null}
        {!customer.name && customer.company ? <p className="mt-0.5 text-notice">No contact name</p> : null}
      </div>
      <div className="col-span-2 min-w-0 lg:col-span-1">
        <p className={`break-words ${customer.email ? "" : "text-notice"}`}>{customer.email ?? "No email"}</p>
        {customer.phone ? <p className="mt-0.5 break-words text-slate">{customer.phone}</p> : null}
      </div>
      <div className="min-w-0">
        <p className="text-slate xl:sr-only">Last order</p>
        {customer.last_at ? (
          <>
            <p className="font-medium">{shortMoment(customer.last_at, today)}</p>
            <p className="mt-0.5 line-clamp-2 break-words text-slate">{goods.length === 0 ? "No line items yet" : goods.map((item) => `${item.quantity} ${item.description}`).join(", ")}</p>
          </>
        ) : (
          <p className="text-slate">None yet</p>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-slate xl:sr-only">Open work</p>
        {work ? (
          <>
            <Link href={`/admin/invoices/${work.invoice.id}`} className="font-medium underline underline-offset-4 hover:text-lime">
              {work.invoice.status === "draft" ? "Draft" : "Invoice"} {work.invoice.number}
            </Link>
            <p className={`mt-0.5 ${TONES[work.tone]}`}>{work.tone === "late" ? work.when : work.step}</p>
          </>
        ) : (
          <p className="text-slate">None</p>
        )}
      </div>
      <div className="min-w-0">
        <p className="text-slate xl:sr-only">Billing address</p>
        {lines.length ? (
          lines.map((line) => (
            <p key={line} className="break-words">
              {line}
            </p>
          ))
        ) : (
          <p className="text-notice">No address</p>
        )}
      </div>
    </li>
  );
}

/** How many customers are in each state and city. */
function Places({ places }: { places: Awaited<ReturnType<typeof customerPlaces>> }) {
  const top = places.states[0]?.total ?? 0;
  if (places.states.length === 0 && places.cities.length === 0) return null;
  return (
    <details className={`mt-10 ${cardClass}`}>
      <summary className="cursor-pointer font-semibold">
        Where customers are <span className="text-sm font-normal text-slate">({places.withoutAddress} without an address yet)</span>
      </summary>
      <div className="mt-5 grid gap-8 md:grid-cols-2">
        <section aria-labelledby="states-heading">
          <h2 id="states-heading" className="text-sm font-semibold">
            By state
          </h2>
          <ul className="mt-3 flex flex-col gap-2">
            {places.states.map((row) => (
              <li key={row.state} className="grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3 text-sm">
                <span className="truncate">{US_STATES[row.state] ?? row.state}</span>
                <meter min={0} max={top} value={row.total} className="h-2 w-full" aria-label={`${row.total} customers`} />
                <span className="text-right font-semibold">{row.total}</span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="cities-heading">
          <h2 id="cities-heading" className="text-sm font-semibold">
            Top cities
          </h2>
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
        </section>
      </div>
    </details>
  );
}
