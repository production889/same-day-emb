"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROLE_HELP, ROLE_LABELS, STAFF_ROLES } from "@/domain/staff";

import { addStaffAction, newLinkAction, type StaffLinkState } from "./actions";

const fieldClass = "h-11 rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm font-semibold";
const EMPTY: StaffLinkState = { error: null, link: null };

function LinkToSend({ link }: { link: NonNullable<StaffLinkState["link"]> }) {
  const [copied, setCopied] = useState(false);
  return (
    <div role="status" className="rounded-xl border border-lime p-4 text-sm">
      <p className="font-semibold text-lime">Send this link to {link.name} so they can choose a password.</p>
      <p className="mt-2 break-all">{link.url}</p>
      <Button
        type="button"
        size="md"
        variant="outline"
        className="mt-3"
        onClick={() =>
          navigator.clipboard.writeText(link.url).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
      >
        {copied ? "Copied" : "Copy link"}
      </Button>
      <p className="mt-2 text-slate">It works once, for 7 days, and is only shown now. Anyone with it can sign in as {link.name}, so send it only to them.</p>
    </div>
  );
}

export function AddStaffForm() {
  const [state, action, saving] = useActionState(addStaffAction, EMPTY);
  const [values, setValues] = useState({ name: "", username: "", role: "production", email: "" });
  const set = (field: keyof typeof values) => (event: { target: { value: string } }) => setValues((current) => ({ ...current, [field]: event.target.value }));
  return (
    <form action={action} className="mt-4 flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <label className={labelClass}>
          Name
          <Input name="name" maxLength={60} value={values.name} onChange={set("name")} placeholder="Jenny" autoComplete="off" className={fieldClass} />
        </label>
        <label className={labelClass}>
          Username
          <Input name="username" maxLength={30} value={values.username} onChange={set("username")} placeholder="jenny" autoComplete="off" autoCapitalize="none" spellCheck={false} className={fieldClass} />
        </label>
        <label className={labelClass}>
          Role
          <select name="role" value={values.role} onChange={set("role")} className={fieldClass}>
            {STAFF_ROLES.map((role) => (
              <option key={role} value={role}>
                {ROLE_LABELS[role]}
              </option>
            ))}
          </select>
        </label>
        {values.role === "digitizer" ? (
          <label className={`${labelClass} sm:col-span-3`}>
            Email for new work
            <Input name="email" type="email" maxLength={200} value={values.email} onChange={set("email")} autoComplete="off" className={fieldClass} />
          </label>
        ) : null}
      </div>
      <ul className="flex flex-col gap-1 text-sm text-slate">
        {STAFF_ROLES.map((role) => (
          <li key={role}>
            <span className="font-semibold text-foreground">{ROLE_LABELS[role]}:</span> {ROLE_HELP[role]}
          </li>
        ))}
      </ul>
      {state.error && !saving ? (
        <p role="alert" className="text-sm font-semibold text-notice">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="md" className="self-start" disabled={saving}>
        {saving ? "Adding…" : "Add person"}
      </Button>
      {state.link ? <LinkToSend key={state.link.url} link={state.link} /> : null}
    </form>
  );
}

export function NewLinkForm({ id, ready }: { id: string; ready: boolean }) {
  const [state, action, working] = useActionState(newLinkAction, EMPTY);
  return (
    <form action={action} className={state.link ? "basis-full" : ""}>
      <input type="hidden" name="id" value={id} />
      {state.link ? (
        <LinkToSend link={state.link} />
      ) : (
        <Button type="submit" size="md" variant="outline" disabled={working}>
          {ready ? "Reset password" : "New link"}
        </Button>
      )}
      {state.error ? <p className="mt-2 text-sm font-semibold text-notice">{state.error}</p> : null}
    </form>
  );
}
