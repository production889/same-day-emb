"use client";

import { useActionState, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROLE_HELP, ROLE_LABELS, STAFF_ROLES } from "@/domain/staff";

import { addStaffAction, emailLinkAction, newLinkAction, type EmailLinkState, type StaffLinkState } from "./actions";

const fieldClass = "h-11 rounded-lg border border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm font-semibold";
const EMPTY: StaffLinkState = { error: null, link: null };
const NOT_SENT: EmailLinkState = { error: null, sentTo: null };

function LinkToSend({ link }: { link: NonNullable<StaffLinkState["link"]> }) {
  const [copied, setCopied] = useState(false);
  const [email, setEmail] = useState(link.email ?? "");
  const [sending, action, isSending] = useActionState(emailLinkAction, NOT_SENT);
  return (
    <div className="rounded-xl border border-lime p-4 text-sm">
      <p role="status" className="font-semibold text-lime">Send this link to {link.name} so they can choose a password.</p>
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
      <form action={action} className="mt-4 flex flex-wrap items-end gap-2">
        <input type="hidden" name="token" value={link.token} />
        <label className={`${labelClass} min-w-56 flex-1`}>
          Or email it to {link.name}
          <Input name="to" type="email" required maxLength={200} value={email} onChange={(event) => setEmail(event.target.value)} autoComplete="off" className={fieldClass} />
        </label>
        <Button type="submit" size="md" disabled={isSending}>
          {isSending ? "Sending…" : "Send email"}
        </Button>
      </form>
      {sending.sentTo && !isSending ? (
        <p role="status" className="mt-2 font-semibold text-lime">
          Sent to {sending.sentTo}.
        </p>
      ) : null}
      {sending.error && !isSending ? (
        <p role="alert" className="mt-2 font-semibold text-notice">
          {sending.error}
        </p>
      ) : null}
      <p className="mt-2 text-slate">It works once, for 7 days, and is only shown now. Anyone with it can sign in as {link.name}, so send it only to them.</p>
    </div>
  );
}

export function AddStaffForm() {
  const [state, action, saving] = useActionState(addStaffAction, EMPTY);
  const [values, setValues] = useState({ name: "", username: "", role: "production", email: "" });
  const set = (field: keyof typeof values) => (event: { target: { value: string } }) => setValues((current) => ({ ...current, [field]: event.target.value }));
  return (
    <div className="mt-4 flex flex-col gap-4">
      {/* React resets a form after its action, which would show the first role while another is still chosen. */}
      <form action={action} onReset={(event) => event.preventDefault()} className="flex flex-col gap-4">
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
      </form>
      {state.link ? <LinkToSend key={state.link.url} link={state.link} /> : null}
    </div>
  );
}

export function NewLinkForm({ id, ready }: { id: string; ready: boolean }) {
  const [state, action, working] = useActionState(newLinkAction, EMPTY);
  if (state.link) {
    return (
      <div className="basis-full">
        <LinkToSend link={state.link} />
      </div>
    );
  }
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="md" variant="outline" disabled={working}>
        {ready ? "Reset password" : "New link"}
      </Button>
      {state.error ? <p className="mt-2 text-sm font-semibold text-notice">{state.error}</p> : null}
    </form>
  );
}
