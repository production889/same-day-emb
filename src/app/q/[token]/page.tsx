import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getLatestMockup, getQuoteByToken } from "@/server/db";
import { syncPayment } from "@/server/payments";
import { isStripeConfigured } from "@/server/stripe";

import { acceptQuoteAction, payAction } from "./actions";

export const metadata: Metadata = { title: "Your quote", robots: { index: false, follow: false } };

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const fieldClass = "h-12 rounded-lg border-line-strong bg-raised/60 px-3.5 text-base text-foreground";
const labelClass = "flex flex-col gap-1.5 text-sm text-slate";
const ERRORS: Record<string, string> = {
  pay: "We couldn't open the payment page just now. Please try again in a minute, or reply to your quote email.",
  details: "Please check your billing address. We need a street address, city, 2-letter state and a 5-digit ZIP code.",
  busy: "Too many tries in a short time. Please wait a few minutes and try again.",
};
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

function calendarDay(iso: string | null): string | null {
  if (iso === null) return null;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(date);
}

/** The customer's quote page. Anyone with the link can open it, so the link token is long and random. */
export default async function CustomerQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ error?: string; paid?: string; approved?: string; edit?: string }>;
}) {
  const { token } = await params;
  const found = TOKEN_PATTERN.test(token) ? await getQuoteByToken(token) : null;
  if (found === null) notFound();
  const quote = await syncPayment(found);

  const { error, paid, approved, edit } = await searchParams;
  const accepted = quote.customer_accepted_at !== null;
  const showDetailsForm = quote.status === "approved" && (!accepted || edit === "1");
  const hasPreview = (await getLatestMockup(quote.id)) !== null;
  const isPaid = quote.status === "paid";
  const neededBy = calendarDay(quote.requested_date);
  const method = quote.decoration_method === "embroidery" ? "Embroidery" : quote.decoration_method === "dtf" ? "DTF print" : null;
  const job = [quote.quantity, quote.garment_color, quote.product].filter((part) => part !== null && part !== "").join(" ");

  const lines: Array<[label: string, amount: number]> = [];
  if (quote.final_per_piece !== null && quote.quantity !== null) {
    lines.push([`${quote.quantity} × ${dollars.format(quote.final_per_piece)} each`, quote.final_per_piece * quote.quantity]);
  }
  if (quote.final_setup_fee) lines.push(["Setup fee", quote.final_setup_fee]);
  if (quote.other_charges) lines.push(["Shipping and tax", quote.other_charges]);

  return (
    <div className="mx-auto max-w-3xl px-5 py-14 md:px-8 md:py-20">
      <p className="text-sm font-semibold tracking-[0.18em] text-lime uppercase">Your quote</p>
      <h1 className="display-type mt-4 text-title">{job || "Your order"}</h1>
      {quote.customer_name ? <p className="mt-3 text-slate">Prepared for {quote.customer_name}.</p> : null}

      {isPaid ? (
        <p role="status" className="mt-8 rounded-xl border border-lime px-5 py-4 font-semibold text-lime">
          Payment received. Thank you! We&apos;ll be in touch with your final proof and timing.
        </p>
      ) : paid ? (
        <p role="status" className="mt-8 rounded-xl border border-line-strong px-5 py-4">
          Thanks. Your payment is still being confirmed. Refresh this page in a minute.
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-8 rounded-xl border border-danger px-5 py-4 text-danger">
          {ERRORS[error] ?? ERRORS.pay}
        </p>
      ) : null}
      {approved && accepted && !isPaid && !error ? (
        <p role="status" className="mt-8 rounded-xl border border-lime px-5 py-4 font-semibold text-lime">
          Quote approved. Your details are saved.
        </p>
      ) : null}

      {hasPreview ? (
        <figure className="mt-8">
          {/* Served by this site for this quote only; next/image adds nothing here. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/q/${token}/preview`} alt="Preview of your logo on the garment" className="w-full max-w-md rounded-2xl" />
          <figcaption className="mt-3 text-sm text-slate">
            AI-generated preview. Colors, size and small details are approximate. We send a final proof before production.
          </figcaption>
        </figure>
      ) : null}

      <section aria-labelledby="details-heading" className="mt-8 rounded-2xl border border-line bg-charcoal p-6">
        <h2 id="details-heading" className="text-lg font-semibold">
          Order details
        </h2>
        <dl className="mt-4 grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2.5">
          {quote.garment_source === "customer-supplied" ? (
            <>
              <dt className="text-slate">Garment</dt>
              <dd className="font-semibold">Your own items</dd>
            </>
          ) : quote.suggested_style ? (
            <>
              <dt className="text-slate">Garment</dt>
              <dd className="font-semibold">{quote.suggested_style}</dd>
            </>
          ) : null}
          {quote.size_breakdown ? (
            <>
              <dt className="text-slate">Sizes</dt>
              <dd className="font-semibold">{quote.size_breakdown}</dd>
            </>
          ) : null}
          {method ? (
            <>
              <dt className="text-slate">Decoration</dt>
              <dd className="font-semibold">{quote.placement ? `${method}, ${quote.placement}` : method}</dd>
            </>
          ) : null}
          {neededBy ? (
            <>
              <dt className="text-slate">Needed by</dt>
              <dd className="font-semibold">{neededBy}</dd>
            </>
          ) : null}
        </dl>
      </section>

      <section aria-labelledby="price-heading" className="mt-6 rounded-2xl border border-lime bg-charcoal p-6">
        <h2 id="price-heading" className="text-lg font-semibold">
          Price
        </h2>
        <dl className="mt-4 flex flex-col gap-2.5">
          {lines.map(([label, amount]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="text-slate">{label}</dt>
              <dd className="font-semibold">{dollars.format(amount)}</dd>
            </div>
          ))}
          <div className="mt-2 flex justify-between gap-4 border-t border-line pt-4 text-xl font-semibold">
            <dt>Total</dt>
            <dd>{quote.final_total === null ? "" : dollars.format(quote.final_total)}</dd>
          </div>
        </dl>

        {isPaid ? null : showDetailsForm ? (
          <form action={acceptQuoteAction} className="mt-6 border-t border-line pt-6">
            <input type="hidden" name="token" value={token} />
            <h3 className="text-lg font-semibold">Approve this quote</h3>
            <p className="mt-2 text-sm text-slate">Add your billing details to approve. Payment comes next.</p>
            <div className="mt-4 grid gap-4 sm:grid-cols-6">
              <label className={`${labelClass} sm:col-span-6`}>
                Company name (optional)
                <Input name="companyName" defaultValue={quote.company_name ?? ""} maxLength={120} autoComplete="organization" className={fieldClass} />
              </label>
              <label className={`${labelClass} sm:col-span-4`}>
                Billing street address
                <Input name="line1" defaultValue={quote.billing_line1 ?? ""} required minLength={3} maxLength={120} autoComplete="billing address-line1" className={fieldClass} />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>
                Suite or unit (optional)
                <Input name="line2" defaultValue={quote.billing_line2 ?? ""} maxLength={120} autoComplete="billing address-line2" className={fieldClass} />
              </label>
              <label className={`${labelClass} sm:col-span-3`}>
                City
                <Input name="city" defaultValue={quote.billing_city ?? ""} required minLength={2} maxLength={80} autoComplete="billing address-level2" className={fieldClass} />
              </label>
              <label className={`${labelClass} sm:col-span-1`}>
                State
                <Input name="state" defaultValue={quote.billing_state ?? ""} required minLength={2} maxLength={2} placeholder="CA" autoComplete="billing address-level1" className={`${fieldClass} uppercase`} />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>
                ZIP code
                <Input name="zip" defaultValue={quote.billing_zip ?? ""} required inputMode="numeric" maxLength={10} autoComplete="billing postal-code" className={fieldClass} />
              </label>
            </div>
            <Button type="submit" size="xl" className="mt-6">
              {accepted ? "Save details" : "Approve quote"}
            </Button>
          </form>
        ) : !accepted ? null : isStripeConfigured() ? (
          <form action={payAction} className="mt-6">
            <input type="hidden" name="token" value={token} />
            <Button type="submit" size="xl">
              Pay {quote.final_total === null ? "" : dollars.format(quote.final_total)}
            </Button>
            <p className="mt-3 text-sm text-slate">You&apos;ll pay on Stripe&apos;s secure page. We never see your card number.</p>
          </form>
        ) : (
          <p className="mt-6 text-slate">Thanks for approving. We&apos;ll email you payment details shortly.</p>
        )}
        {accepted && !showDetailsForm ? (
          <div className="mt-6 border-t border-line pt-5 text-sm text-slate">
            <p className="font-semibold text-foreground">Billing details</p>
            {quote.company_name ? <p className="mt-1">{quote.company_name}</p> : null}
            <p className="mt-1">
              {[quote.billing_line1, quote.billing_line2].filter(Boolean).join(", ")}
              <br />
              {quote.billing_city}, {quote.billing_state} {quote.billing_zip}
            </p>
            {isPaid ? null : (
              <a href={`/q/${token}?edit=1`} className="mt-2 inline-block font-semibold text-lime hover:underline">
                Edit details
              </a>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
