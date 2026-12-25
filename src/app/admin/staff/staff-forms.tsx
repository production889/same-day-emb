"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROLE_HELP, ROLE_LABELS, STAFF_ROLES, type StaffRole } from "@/domain/staff";

import { addStaffAction, newLinkAction, setActiveAction, setEmailAction, setRoleAction, type StaffLinkState } from "./actions";

const fieldClass = "h-11 rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";
const smallField = "h-10 rounded-lg border border-line-strong bg-raised/60 px-3 text-sm text-foreground";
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
      <p aria-live="polite" className="text-sm text-slate">
        <span className="font-semibold text-foreground">{ROLE_LABELS[values.role as StaffRole]}:</span> {ROLE_HELP[values.role as StaffRole]}
      </p>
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

/** The Save button of a one-field form. It appears once the field changes. Without JavaScript it is always there. */
function SaveIfChanged({ changed, label }: { changed: boolean; label: string }) {
  const button = (
    <Button type="submit" size="md">
      {label}
    </Button>
  );
  return changed ? button : <noscript>{button}</noscript>;
}

export function RoleForm({ id, name, role }: { id: string; name: string; role: StaffRole }) {
  const [chosen, setChosen] = useState<string>(role);
  return (
    <form action={setRoleAction} className="flex items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <select name="role" value={chosen} onChange={(event) => setChosen(event.target.value)} aria-label={`Role for ${name}`} className={smallField}>
        {STAFF_ROLES.map((option) => (
          <option key={option} value={option}>
            {ROLE_LABELS[option]}
          </option>
        ))}
      </select>
      <SaveIfChanged changed={chosen !== role} label="Save role" />
    </form>
  );
}

export function EmailForm({ id, name, email }: { id: string; name: string; email: string }) {
  const [typed, setTyped] = useState(email);
  return (
    <form action={setEmailAction} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <Input name="email" type="email" maxLength={200} value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="Email for new work" aria-label={`Email for ${name}`} className={`${smallField} w-56`} />
      <SaveIfChanged changed={typed.trim() !== email} label="Save email" />
    </form>
  );
}

/** Asks before turning off a login. The question opens in place, so it also works without JavaScript. */
export function TurnOffForm({ id, name }: { id: string; name: string }) {
  return (
    <form action={setActiveAction} className="has-[details[open]]:basis-full">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value="no" />
      <details className="group">
        <summary className="flex min-h-10 w-fit cursor-pointer list-none items-center rounded-lg px-3 text-sm font-medium text-danger hover:bg-danger/10 group-open:hidden [&::-webkit-details-marker]:hidden">Turn off login</summary>
        <div className="rounded-xl border border-danger/50 p-4 text-sm">
          <p className="font-semibold">Turn off {name}&apos;s login?</p>
          <p className="mt-1 text-slate">They are signed out everywhere at once. You can turn it back on later.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Button type="submit" size="md" variant="destructive">
              Turn off login
            </Button>
            <Button
              type="button"
              size="md"
              variant="outline"
              onClick={(event) => {
                const details = event.currentTarget.closest("details");
                details?.removeAttribute("open");
                details?.querySelector("summary")?.focus();
              }}
            >
              Keep it on
            </Button>
          </div>
        </div>
      </details>
    </form>
  );
}
