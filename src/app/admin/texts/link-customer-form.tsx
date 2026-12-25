"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { matchCustomers, type CustomerChoice } from "@/domain/customer-profile";

import { addCustomerAction, linkCustomerAction } from "./actions";

const fieldClass = "h-11 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm font-semibold";

/** Says who a conversation is with: an existing customer, or a new one added here. */
export function LinkCustomerForm({ phone, customers, suggested }: { phone: string; customers: CustomerChoice[]; suggested: { name: string; email: string } }) {
  const [typed, setTyped] = useState("");
  const [state, add, adding] = useActionState(addCustomerAction, { error: null, name: suggested.name, company: "", email: suggested.email, instagram: "" });
  const matches = matchCustomers(customers, typed);

  return (
    <div className="mt-5 flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <label className={labelClass}>
          Find an existing customer
          <Input type="text" maxLength={80} value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Name, company, email or phone" autoComplete="off" className={fieldClass} />
        </label>
        {matches.length > 0 ? (
          <form action={linkCustomerAction}>
            <input type="hidden" name="phone" value={phone} />
            <ul aria-label="Matching customers" className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {matches.map((customer) => (
                <li key={customer.id} className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-sm">
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">{[customer.name, customer.company].filter(Boolean).join(", ") || "No name"}</span>
                    <span className="block truncate text-slate">{[customer.email, customer.phone].filter(Boolean).join(" · ") || "No email or phone"}</span>
                  </span>
                  <Button type="submit" name="customer" value={customer.id} size="md" variant="outline">
                    Link
                  </Button>
                </li>
              ))}
            </ul>
          </form>
        ) : typed.trim() !== "" ? (
          <p className="text-sm text-slate">No customer matches. Add them below.</p>
        ) : null}
      </div>

      <form action={add} className="flex flex-col gap-4 border-t border-line pt-5">
        <input type="hidden" name="phone" value={phone} />
        <h3 className="font-semibold">Or add a new customer</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>
            Name
            <Input name="name" maxLength={80} defaultValue={state.name} autoComplete="off" className={fieldClass} />
          </label>
          <label className={labelClass}>
            Company (optional)
            <Input name="company" maxLength={80} defaultValue={state.company} autoComplete="off" className={fieldClass} />
          </label>
          <label className={labelClass}>
            Email (optional)
            <Input name="email" type="email" maxLength={120} defaultValue={state.email} autoComplete="off" className={fieldClass} />
          </label>
          <label className={labelClass}>
            Instagram (optional)
            <Input name="instagram" maxLength={120} defaultValue={state.instagram} placeholder="@username" autoComplete="off" className={fieldClass} />
          </label>
        </div>
        {state.error && !adding ? (
          <p role="alert" className="text-sm font-semibold text-notice">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" size="md" className="self-start" disabled={adding}>
          {adding ? "Saving…" : "Add customer"}
        </Button>
        <p className="text-sm text-slate">If a customer already has that email, this conversation is linked to them instead.</p>
      </form>
    </div>
  );
}
