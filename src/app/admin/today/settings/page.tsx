import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { requireOwner } from "@/server/auth";
import { getProductionSettings, listAssignableStaff } from "@/server/production-db";

import { AdminShell } from "../../admin-shell";
import { saveProductionSettingsAction } from "../actions";

export const metadata: Metadata = { title: "Production settings" };

const selectClass = "h-11 w-full rounded-lg border border-line-strong bg-raised/60 px-3 text-sm text-foreground";

/** Choices the owner hasn't settled yet, kept as settings so they change without a code change. */
export default async function ProductionSettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  await requireOwner();
  const { saved } = await searchParams;
  const [settings, staff] = await Promise.all([getProductionSettings(), listAssignableStaff()]);

  return (
    <AdminShell active="today">
      <div className="mx-auto max-w-2xl px-5 py-8 md:px-8 lg:py-10">
        <Link href="/admin/today" className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-slate hover:text-foreground">
          <ArrowLeft aria-hidden="true" className="size-4" />
          Today
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight md:text-3xl">Production settings</h1>
        <p className="mt-1 text-sm text-slate">These only change suggestions and checklists for jobs. Staff still confirm every job.</p>
        {saved === "yes" ? (
          <p role="status" className="mt-4 text-sm font-semibold text-lime">
            Saved.
          </p>
        ) : saved === "invalid" ? (
          <p role="alert" className="mt-4 text-sm font-semibold text-danger">
            That didn&apos;t save. Pick from the lists and try again.
          </p>
        ) : null}

        <form action={saveProductionSettingsAction} className="mt-6 flex flex-col gap-6 rounded-xl border border-line bg-charcoal p-5 md:p-6">
          <PersonField
            id="embroidery-person"
            name="embroideryPersonId"
            label="Default person for embroidery jobs"
            help="Left on the first choice, the active login whose first name is Javier is suggested, if there is exactly one."
            emptyLabel="Javier (by name)"
            value={settings.embroideryPersonId}
            staff={staff}
          />
          <PersonField
            id="dtf-person"
            name="dtfPersonId"
            label="Default person for DTF jobs"
            help="Not decided yet. Until it is, DTF jobs start with nobody suggested."
            emptyLabel="Nobody"
            value={settings.dtfPersonId}
            staff={staff}
          />

          <fieldset>
            <legend className="text-sm font-semibold">Send logos to digitizing</legend>
            <p className="mt-1 text-sm text-slate">When an embroidery job counts as waiting on the digitizer, rather than on payment.</p>
            <div className="mt-3 flex flex-col gap-2">
              <Radio name="digitizeAt" value="paid" checked={settings.digitizeAt === "paid"} label="Once the order is paid" />
              <Radio name="digitizeAt" value="approved" checked={settings.digitizeAt === "approved"} label="As soon as the quote is approved" />
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-sm font-semibold">Proofs for embroidery</legend>
            <p className="mt-1 text-sm text-slate">DTF jobs always need an approved proof.</p>
            <div className="mt-3 flex flex-col gap-2">
              <Radio name="embroideryProofRequired" value="yes" checked={settings.embroideryProofRequired} label="Every embroidery job needs an approved proof" />
              <Radio name="embroideryProofRequired" value="no" checked={!settings.embroideryProofRequired} label="Embroidery jobs can run without one" />
            </div>
          </fieldset>

          <div>
            <Button type="submit" size="md">
              Save settings
            </Button>
          </div>
        </form>
      </div>
    </AdminShell>
  );
}

function PersonField({
  id,
  name,
  label,
  help,
  emptyLabel,
  value,
  staff,
}: {
  id: string;
  name: string;
  label: string;
  help: string;
  emptyLabel: string;
  value: string | null;
  staff: Array<{ id: string; name: string }>;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      <select id={id} name={name} defaultValue={value ?? ""} aria-describedby={`${id}-help`} className={selectClass}>
        <option value="">{emptyLabel}</option>
        {staff.map((person) => (
          <option key={person.id} value={person.id}>
            {person.name}
          </option>
        ))}
      </select>
      <p id={`${id}-help`} className="text-sm text-slate">
        {help}
      </p>
    </div>
  );
}

function Radio({ name, value, checked, label }: { name: string; value: string; checked: boolean; label: string }) {
  return (
    <label className="flex min-h-10 items-center gap-3 text-sm">
      <input type="radio" name={name} value={value} defaultChecked={checked} className="size-4 accent-lime" />
      {label}
    </label>
  );
}
