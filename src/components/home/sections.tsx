import Link from "next/link";

import { StitchRule } from "@/components/brand/stitch";
import { buttonVariants } from "@/components/ui/button";
import { site, startProjectHref } from "@/config/site";

const sectionClass = "mx-auto max-w-6xl px-5 py-20 md:px-8 md:py-28";
const headingClass = "display-type text-title max-w-3xl text-balance";
const leadClass = "mt-5 max-w-2xl text-lg leading-relaxed text-slate";

const steps = [
  {
    title: "Describe your project",
    body: "Tell us what you need, how many, when, and where it's going. Plain language is fine.",
  },
  {
    title: "We review the requirements",
    body: "A person checks the garment, decoration method, artwork, and timing.",
  },
  {
    title: "We find the fastest feasible route",
    body: "We look for the quickest way to produce it that can be done well.",
  },
  {
    title: "You approve",
    body: "You see the plan and the price first. Nothing is made without your OK.",
  },
  {
    title: "We coordinate production and delivery",
    body: "We manage the job through production and get it to you.",
  },
] as const;

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-heading" className="border-t border-line">
      <div className={sectionClass}>
        <h2 id="how-heading" className={headingClass}>
          From a sentence to a finished order
        </h2>
        <p className={leadClass}>
          You shouldn&apos;t have to research printers, call around, or learn production equipment. Tell us
          the job. We work out how to get it made.
        </p>

        <ol className="mt-14 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((step, index) => (
            <li key={step.title}>
              <div className="flex items-center gap-3">
                <span className="display-type text-3xl text-lime tabular-nums">{index + 1}</span>
                <StitchRule className="flex-1" />
              </div>
              <h3 className="mt-5 text-lg leading-snug font-semibold">{step.title}</h3>
              <p className="mt-2 leading-relaxed text-slate">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const services = [
  { name: "Embroidery", body: "Logos and lettering stitched into hats, polos, jackets, and bags." },
  { name: "DTF Printing", body: "Full-color transfers for shirts and soft goods. Good for detailed art." },
  { name: "Custom Apparel", body: "Decorated garments for teams, staff, and brands." },
  { name: "Rush Event Merchandise", body: "Shirts, hats, and giveaways for a date that can't move." },
  { name: "Corporate Uniforms", body: "Consistent, branded workwear for crews and front-of-house teams." },
  {
    name: "Specialty Decoration",
    body: "Your own garments and unusual requests. We review these case by case before accepting.",
  },
] as const;

export function Services() {
  return (
    <section id="services" aria-labelledby="services-heading" className="border-t border-line bg-charcoal/40">
      <div className={sectionClass}>
        <h2 id="services-heading" className={headingClass}>
          What we make
        </h2>
        <ul className="mt-12 grid gap-x-14 md:grid-cols-2">
          {services.map((service) => (
            <li key={service.name} className="grid gap-x-6 gap-y-1 border-t border-line py-6 sm:grid-cols-[13rem_1fr]">
              <h3 className="text-lg font-semibold">{service.name}</h3>
              <p className="leading-relaxed text-slate">{service.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function Network() {
  return (
    <section id="network" aria-labelledby="network-heading" className="border-t border-line">
      <div className={sectionClass}>
        <h2 id="network-heading" className={headingClass}>
          One production floor today. A national network in progress.
        </h2>
        <p className={leadClass}>
          We&apos;re building a network of vetted decoration partners so rush work can be produced close to
          where it&apos;s needed. Here is exactly where that stands.
        </p>

        <dl className="mt-12 grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-lime/50 bg-charcoal p-7">
            <dt className="flex items-center gap-2.5 text-sm font-semibold text-lime">
              <span aria-hidden="true" className="size-2.5 rounded-full bg-lime" />
              Active now
            </dt>
            <dd className="mt-4">
              <p className="text-xl font-semibold">{site.headquarters}</p>
              <p className="mt-2 leading-relaxed text-slate">
                Our headquarters and first production facility, run by {site.parent}.
              </p>
            </dd>
          </div>
          <div className="rounded-2xl border border-dashed border-line-strong p-7">
            <dt className="flex items-center gap-2.5 text-sm font-semibold text-slate">
              <span aria-hidden="true" className="size-2.5 rounded-full border-2 border-slate" />
              Planned
            </dt>
            <dd className="mt-4">
              <p className="text-xl font-semibold">Verified partner facilities in other regions</p>
              <p className="mt-2 leading-relaxed text-slate">
                Not available yet. We&apos;ll list a location here only after that partner has been vetted
                and is taking work.
              </p>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

const audiences = [
  { name: "Event organizers", body: "Merchandise that has to be on site before doors open." },
  { name: "Corporate marketing teams", body: "Branded apparel for launches, offsites, and campaigns." },
  { name: "Agencies", body: "A production contact for client work on a tight turnaround." },
  { name: "Operations departments", body: "Uniforms and replacements for crews and new hires." },
  { name: "Hospitality", body: "Staff apparel for openings, seasons, and events." },
] as const;

export function Businesses() {
  return (
    <section id="businesses" aria-labelledby="businesses-heading" className="border-t border-line bg-charcoal/40">
      <div className={`${sectionClass} grid gap-x-16 gap-y-10 lg:grid-cols-[1fr_1.15fr]`}>
        <div>
          <h2 id="businesses-heading" className={headingClass}>
            For teams with a date that can&apos;t move
          </h2>
          <p className={leadClass}>
            One conversation instead of a round of calls. You give us the brief and the deadline, and you
            get a single point of contact through delivery.
          </p>
        </div>
        <ul>
          {audiences.map((audience) => (
            <li key={audience.name} className="border-t border-line py-5 last:border-b">
              <h3 className="font-semibold">{audience.name}</h3>
              <p className="mt-1 leading-relaxed text-slate">{audience.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function ClosingCta() {
  return (
    <section aria-labelledby="closing-heading" className="border-t border-line">
      <div className={`${sectionClass} flex flex-col items-start gap-8 md:flex-row md:items-end md:justify-between`}>
        <h2 id="closing-heading" className={headingClass}>
          {site.tagline}
        </h2>
        <Link href={startProjectHref} className={buttonVariants({ size: "xl" })}>
          Start a Project
        </Link>
      </div>
    </section>
  );
}
