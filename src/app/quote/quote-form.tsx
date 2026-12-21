"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { ACCEPT_ATTRIBUTE } from "@/domain/files";
import { MAX_REQUEST_FILE_BYTES, MAX_REQUEST_FILES, SERVICES, type QuoteRequestField } from "@/domain/quote-request";

import { sendQuoteRequestAction, type QuoteRequestState } from "./actions";

const INITIAL: QuoteRequestState = { sent: false, error: null, fieldErrors: {} };
const BOX = "w-full rounded-xl border border-line-strong bg-raised/60 px-3 py-2.5 text-base text-foreground aria-invalid:border-danger";

function Field({ id, label, required, error, children }: { id: string; label: string; required?: boolean; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
        {required ? <span className="text-danger"> *</span> : null}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function QuoteRequestForm() {
  const [state, action, sending] = useActionState(sendQuoteRequestAction, INITIAL);
  const [fileError, setFileError] = useState<string | null>(null);
  const errors = state.fieldErrors;
  const invalid = (name: QuoteRequestField) => (errors[name] ? { "aria-invalid": true, "aria-describedby": `${name}-error` } : {});

  // Sent by hand so the fields keep what was typed when something needs fixing.
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fileError) return;
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  }

  function checkFiles(files: FileList | null) {
    const list = Array.from(files ?? []);
    if (list.length > MAX_REQUEST_FILES) setFileError(`Please attach at most ${MAX_REQUEST_FILES} files.`);
    else if (list.reduce((sum, file) => sum + file.size, 0) > MAX_REQUEST_FILE_BYTES) setFileError("Your files are too large together. Please attach smaller files, up to 3.5 MB in all.");
    else setFileError(null);
  }

  if (state.sent) {
    return (
      <div role="status" className="mt-10 rounded-2xl border border-line bg-charcoal p-6 leading-relaxed">
        <p className="text-lg font-semibold">Thanks for contacting Same Day Embroidery!</p>
        <p className="mt-3">We&apos;ve received your request. A member of the Same Day Embroidery team will review the details and contact you shortly to discuss your order, pricing, and turnaround time.</p>
        <p className="mt-3">Please keep an eye on your email and phone for our response.</p>
        <p className="mt-3">We look forward to bringing your design to life!</p>
        <p className="mt-3">
          Best,
          <br />
          Same Day Embroidery
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-10 flex flex-col gap-6" noValidate>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field id="firstName" label="First Name" required error={errors.firstName}>
          <input id="firstName" name="firstName" autoComplete="given-name" maxLength={60} required className={BOX} {...invalid("firstName")} />
        </Field>
        <Field id="lastName" label="Last Name" required error={errors.lastName}>
          <input id="lastName" name="lastName" autoComplete="family-name" maxLength={60} required className={BOX} {...invalid("lastName")} />
        </Field>
        <Field id="email" label="Email" required error={errors.email}>
          <input id="email" name="email" type="email" autoComplete="email" maxLength={200} required className={BOX} {...invalid("email")} />
        </Field>
        <Field id="phone" label="Phone" required error={errors.phone}>
          <input id="phone" name="phone" type="tel" autoComplete="tel" maxLength={30} required className={BOX} {...invalid("phone")} />
        </Field>
      </div>
      <Field id="business" label="Business or Organization Name" required error={errors.business}>
        <input id="business" name="business" autoComplete="organization" maxLength={120} required className={BOX} {...invalid("business")} />
      </Field>
      <Field id="details" label="Project Details" required error={errors.details}>
        <textarea id="details" name="details" rows={5} maxLength={4000} required className={BOX} {...invalid("details")} />
      </Field>
      <div className="grid gap-6 sm:grid-cols-2">
        <Field id="service" label="What service do you need?" error={errors.service}>
          <select id="service" name="service" defaultValue="" className={BOX} {...invalid("service")}>
            <option value="">Please select</option>
            {SERVICES.map((service) => (
              <option key={service.value} value={service.value}>
                {service.label}
              </option>
            ))}
          </select>
        </Field>
        <Field id="quantity" label="How Many Items" error={errors.quantity}>
          <input id="quantity" name="quantity" inputMode="numeric" pattern="[0-9]*" maxLength={6} className={BOX} {...invalid("quantity")} />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">Are You Providing Items?</legend>
        <div className="mt-2 flex gap-6">
          <label className="flex items-center gap-2">
            <input type="radio" name="providingItems" value="yes" /> Yes
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" name="providingItems" value="no" /> No
          </label>
        </div>
        {errors.providingItems ? <p className="text-sm text-danger">{errors.providingItems}</p> : null}
      </fieldset>
      <Field id="attachments" label="Attachments" error={fileError ?? undefined}>
        <input
          id="attachments"
          name="attachments"
          type="file"
          multiple
          accept={ACCEPT_ATTRIBUTE}
          onChange={(event) => checkFiles(event.target.files)}
          className="text-sm text-slate file:mr-3 file:rounded-lg file:border file:border-line-strong file:bg-transparent file:px-3 file:py-2 file:font-semibold file:text-foreground"
        />
        <p className="text-sm text-slate">Supported format: JPG, PNG, PDF, SVG, AI, EPS and embroidery files. Up to {MAX_REQUEST_FILES} files, 3.5 MB in all.</p>
      </Field>
      {/* Hidden from people; only bots fill it in. */}
      <div aria-hidden="true" className="hidden">
        <label htmlFor="website">Website</label>
        <input id="website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      {state.error && !sending ? (
        <p role="alert" className="rounded-xl border border-danger px-4 py-3 text-danger">
          {state.error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="self-start" disabled={sending || fileError !== null}>
        {sending ? "Sending…" : "Request My Quote"}
      </Button>
    </form>
  );
}
