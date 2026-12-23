import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROLE_LABELS, STAFF_ROLES } from "@/domain/staff";
import { requireOwner } from "@/server/auth";
import { listStaff } from "@/server/staff-db";

import { timestamp } from "../format";
import { setActiveAction, setEmailAction, setRoleAction } from "./actions";
import { AddStaffForm, NewLinkForm } from "./staff-forms";
import { AdminShell } from "../admin-shell";

export const metadata: Metadata = { title: "Staff" };
export const dynamic = "force-dynamic";

const NOTICES: Record<string, string> = { saved: "Role saved.", email: "Email saved.", "bad-email": "That email address doesn't look right. Nothing was changed.", on: "Login turned on.", off: "Login turned off. They were signed out everywhere." };
const cardClass = "rounded-2xl border border-line bg-charcoal p-6";

/** The owner's list of logins: who can sign in, and what each person can open. */
export default async function StaffPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  await requireOwner();
  const { notice } = await searchParams;
  const staff = await listStaff();

  return (
    <AdminShell active="staff">
    <div className="mx-auto max-w-6xl px-5 py-12 md:px-8">
      <h1 className="display-type text-title">Staff</h1>
      <p className="mt-2 max-w-2xl text-slate">Give each person their own login. Your own password keeps working and is only for you.</p>
      {notice && NOTICES[notice] ? (
        <p role="status" className="mt-5 font-semibold text-lime">
          {NOTICES[notice]}
        </p>
      ) : null}

      <section aria-labelledby="add-heading" className={`mt-5 ${cardClass}`}>
        <h2 id="add-heading" className="text-lg font-semibold">
          Add a person
        </h2>
        <AddStaffForm />
      </section>

      <section aria-labelledby="people-heading" className={`mt-6 ${cardClass}`}>
        <h2 id="people-heading" className="text-lg font-semibold">
          People
        </h2>
        {staff.length === 0 ? (
          <p className="mt-3 text-sm text-slate">Nobody yet.</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-line">
            {staff.map((person) => (
              <li key={person.id} className="flex flex-wrap items-center gap-3 py-4">
                <div className="min-w-48 flex-1">
                  <p className="font-semibold">
                    {person.name} <span className="font-normal text-slate">({person.username})</span>
                  </p>
                  <p className="text-sm text-slate">
                    {ROLE_LABELS[person.role]} · {!person.active ? "Turned off" : !person.ready ? "Hasn't chosen a password yet" : person.last_sign_in_at ? `Last signed in ${timestamp(person.last_sign_in_at)}` : "Never signed in"}
                  </p>
                </div>
                {person.active && person.role === "digitizer" ? (
                  <form action={setEmailAction} className="flex items-center gap-2">
                    <input type="hidden" name="id" value={person.id} />
                    <Input key={person.email} name="email" type="email" maxLength={200} defaultValue={person.email ?? ""} placeholder="Email for new work" aria-label={`Email for ${person.name}`} className="h-10 w-56 rounded-lg border-line-strong bg-raised/60 px-3 text-sm text-foreground" />
                    <Button type="submit" size="md" variant="outline">
                      Save email
                    </Button>
                  </form>
                ) : null}
                {person.active ? (
                  <>
                    <form action={setRoleAction} className="flex items-center gap-2">
                      <input type="hidden" name="id" value={person.id} />
                      <select key={person.role} name="role" defaultValue={person.role} aria-label={`Role for ${person.name}`} className="h-10 rounded-lg border border-line-strong bg-raised/60 px-3 text-sm text-foreground">
                        {STAFF_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {ROLE_LABELS[role]}
                          </option>
                        ))}
                      </select>
                      <Button type="submit" size="md" variant="outline">
                        Save role
                      </Button>
                    </form>
                    <NewLinkForm id={person.id} ready={person.ready} />
                  </>
                ) : null}
                <form action={setActiveAction}>
                  <input type="hidden" name="id" value={person.id} />
                  <input type="hidden" name="active" value={person.active ? "no" : "yes"} />
                  <Button type="submit" size="md" variant="outline">
                    {person.active ? "Turn off login" : "Turn on login"}
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
    </AdminShell>
  );
}
