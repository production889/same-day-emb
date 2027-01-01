import type { Metadata } from "next";

import { Button, buttonVariants } from "@/components/ui/button";
import { ROLE_HELP, ROLE_LABELS, STAFF_ROLES } from "@/domain/staff";
import { requireOwner } from "@/server/auth";
import { listStaff } from "@/server/staff-db";

import { timestamp } from "../format";
import { EmptyState, PageHeader, cardClass, listClass, pageClass } from "../page-ui";
import { setActiveAction } from "./actions";
import { AddStaffForm, EmailForm, NewLinkForm, RoleForm, TurnOffForm } from "./staff-forms";
import { AdminShell } from "../admin-shell";

export const metadata: Metadata = { title: "Staff" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = { saved: "Role saved.", email: "Email saved.", "bad-email": "That email address doesn't look right. Nothing was changed.", on: "Login turned on.", off: "Login turned off. They were signed out everywhere." };

/** The owner's list of logins: who can sign in, and what each person can open. */
export default async function StaffPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  await requireOwner();
  const { notice } = await searchParams;
  const staff = await listStaff();

  return (
    <AdminShell active="staff">
    <div className={pageClass}>
      <PageHeader title="Staff">Give each person their own login. Your own password keeps working and is only for you.</PageHeader>
      {notice && NOTICES[notice] ? (
        <p role="status" className="mt-4 text-sm font-semibold text-lime">
          {NOTICES[notice]}
        </p>
      ) : null}

      <details className="group mt-6" open={staff.length === 0}>
        <summary className={`${buttonVariants({ size: "md" })} cursor-pointer list-none group-open:hidden [&::-webkit-details-marker]:hidden`}>Add a person</summary>
        <section aria-labelledby="add-heading" className={cardClass}>
          <h2 id="add-heading" className="text-lg font-semibold">
            Add a person
          </h2>
          <AddStaffForm />
        </section>
      </details>

      <section aria-labelledby="people-heading" className="mt-6">
        <h2 id="people-heading" className="text-lg font-semibold">
          People
        </h2>
        <div className="mt-3">
          {staff.length === 0 ? (
            <EmptyState title="Only you can sign in">Add a person above. You get a link to send them, and they choose their own password.</EmptyState>
          ) : (
            <ul className={listClass}>
              {staff.map((person) => (
                <li key={person.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
                  <div className="min-w-48 flex-1">
                    <p className="font-semibold">
                      {person.name} <span className="font-normal text-slate">({person.username})</span>
                    </p>
                    <p className="mt-0.5 text-sm text-slate">
                      {person.active ? "" : `${ROLE_LABELS[person.role]} · `}
                      {!person.active ? "Turned off" : !person.ready ? "Hasn't chosen a password yet" : person.last_sign_in_at ? `Last signed in ${timestamp(person.last_sign_in_at)}` : "Never signed in"}
                    </p>
                  </div>
                  {person.active && person.role === "digitizer" ? <EmailForm key={`email-${person.email}`} id={person.id} name={person.name} email={person.email ?? ""} /> : null}
                  {person.active ? (
                    <>
                      <RoleForm key={`role-${person.role}`} id={person.id} name={person.name} role={person.role} />
                      <NewLinkForm id={person.id} ready={person.ready} />
                      <TurnOffForm id={person.id} name={person.name} />
                    </>
                  ) : (
                    <form action={setActiveAction}>
                      <input type="hidden" name="id" value={person.id} />
                      <input type="hidden" name="active" value="yes" />
                      <Button type="submit" size="md" variant="outline">
                        Turn on login
                      </Button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="roles-heading" className={`mt-10 ${cardClass}`}>
        <h2 id="roles-heading" className="text-lg font-semibold">
          What each role can open
        </h2>
        <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
          {STAFF_ROLES.map((role) => (
            <div key={role}>
              <dt className="font-semibold">{ROLE_LABELS[role]}</dt>
              <dd className="mt-0.5 text-slate">{ROLE_HELP[role]}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
    </AdminShell>
  );
}
