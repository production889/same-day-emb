import type { Metadata } from "next";

import { QuoteRequestForm } from "./quote-form";

export const metadata: Metadata = { title: "Request a Custom Quote" };

/** The quote request form. It replaces the Shopify form; a submission goes straight to the owner's quotes. */
export default function QuoteRequestPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-14 md:px-8 md:py-20">
      <h1 className="display-type text-title">Request a Custom Quote</h1>
      <p className="mt-3 text-slate">Tell us about your embroidery or DTF project, and our team will contact you with pricing and turnaround details.</p>
      <QuoteRequestForm />
    </div>
  );
}
