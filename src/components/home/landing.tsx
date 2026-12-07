import type { StaticImageData } from "next/image";
import Link from "next/link";

import customApparel from "@/assets/landing/custom-apparel.jpg";
import embroidery from "@/assets/landing/embroidery.jpg";
import teamsEvents from "@/assets/landing/teams-events.jpg";
import { landing, signInHref } from "@/config/site";
import { IntakeChat } from "@/features/intake/components/intake-chat";

import { ChatOrText } from "./chat-or-text";

const GALLERY: ReadonlyArray<{ image: StaticImageData; label: string; alt: string }> = [
  { image: embroidery, label: "Embroidery", alt: "A cap being stitched on an embroidery machine" },
  { image: customApparel, label: "Custom apparel", alt: "A white and a black T-shirt, each with a small chest logo" },
  { image: teamsEvents, label: "Teams & events", alt: "A person wearing a dark crew sweatshirt with printed lettering" },
];

/** The approved landing page: cream background, one composer that opens the working chat, three photos. */
export function Landing() {
  const [lineOne, lineTwo] = landing.headline;

  return (
    <div className="landing flex min-h-dvh flex-col bg-ink text-foreground">
      <div aria-hidden="true" className="landing-thread" />

      <header className="border-b border-line">
        <div className="mx-auto flex h-[4.75rem] max-w-[68.75rem] items-center justify-between gap-6 px-5 md:px-[1.875rem]">
          <Link href="/" aria-label="Same Day home" className="landing-wordmark rounded-sm text-[1.3rem] uppercase">
            {landing.wordmark}
          </Link>
          <div className="flex items-center gap-6">
            <p className="text-[0.6875rem] font-semibold tracking-[0.04em] uppercase">{landing.headerNote}</p>
            <Link href={signInHref} className="flex min-h-11 items-center rounded-sm text-[0.6875rem] font-semibold tracking-[0.04em] uppercase hover:underline">
              Sign In
            </Link>
          </div>
        </div>
      </header>

      <section id="start" aria-labelledby="hero-heading" className="mx-auto w-full max-w-[68.75rem] px-5 pt-14 md:px-[1.875rem] md:pt-16">
        <div className="mx-auto max-w-[41.5rem] text-center">
          <p className="text-[0.6875rem] font-semibold tracking-[0.14em] uppercase">{landing.eyebrow}</p>
          <h1 id="hero-heading" className="landing-headline mt-6">
            <span className="block">{lineOne}</span>
            <span className="block">{lineTwo}</span>
          </h1>
          <p className="mt-7 text-[0.9375rem] text-slate">{landing.supporting}</p>
        </div>

        {/* Phones text the AI quote line; computers keep the chat. */}
        <ChatOrText
          text={
            <>
              <a href={landing.quoteTextHref} className="flex h-14 items-center justify-center rounded-xl bg-lime text-base font-semibold text-ink hover:bg-lime-deep">
                {landing.quoteTextButton}
              </a>
              <p className="mt-3 text-[0.75rem] text-slate">
                {landing.quoteTextNumber}. {landing.quoteTextNote}
              </p>
            </>
          }
          chat={<IntakeChat />}
        />

        <ul className="mt-6 flex flex-wrap justify-center gap-x-7 gap-y-2 text-[0.75rem] font-medium">
          {landing.promises.map((promise) => (
            <li key={promise}>{promise}</li>
          ))}
        </ul>
      </section>

      <section id="services" aria-labelledby="gallery-heading" className="mx-auto w-full max-w-[68.75rem] px-5 pt-12 pb-10 md:px-[3.25rem]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="gallery-heading" className="text-[0.6875rem] font-bold tracking-[0.02em] uppercase">
            {landing.galleryTitle}
          </h2>
          <p className="text-[0.75rem] text-slate">{landing.galleryNote}</p>
        </div>
        <ul className="mt-4 grid gap-x-[0.9375rem] gap-y-6 sm:grid-cols-3">
          {GALLERY.map((item, index) => (
            <li key={item.label}>
              {/* A plain img: next/image sets an inline style, which the Content Security Policy blocks. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.image.src}
                alt={item.alt}
                width={item.image.width}
                height={item.image.height}
                loading="lazy"
                decoding="async"
                className="aspect-[320/196] w-full rounded-[3px] object-cover"
              />
              <p className="mt-3 text-[0.6875rem] font-semibold tracking-[0.02em] uppercase">
                {String(index + 1).padStart(2, "0")} / {item.label}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <footer className="mt-auto border-t border-line">
        <div className="mx-auto flex max-w-[68.75rem] flex-wrap items-center justify-between gap-4 px-5 py-7 text-[0.75rem] md:px-[1.875rem]">
          <p className="text-slate">{landing.footerLine}</p>
          <nav aria-label="Footer">
            <ul className="flex items-center gap-9 font-medium">
              <li>
                <a href="#services" className="rounded-sm hover:underline">
                  Services
                </a>
              </li>
              <li>
                <button type="button" popoverTarget="talk-to-a-human" className="min-h-11 rounded-sm hover:underline">
                  Talk to a human
                </button>
              </li>
              <li>
                <Link href={signInHref} className="rounded-sm hover:underline">
                  Sign In
                </Link>
              </li>
            </ul>
          </nav>
        </div>
      </footer>

      {/* Native popover: opens and closes without any script. */}
      <div
        id="talk-to-a-human"
        popover="auto"
        className="landing m-auto w-[min(22rem,calc(100vw-2.5rem))] rounded-2xl border border-line bg-charcoal p-6 text-center text-foreground shadow-[0_20px_60px_-15px_rgb(33_37_31/0.35)] backdrop:bg-[rgb(33_37_31/0.35)]"
      >
        <p className="text-[0.6875rem] font-semibold tracking-[0.14em] uppercase">Talk to a human</p>
        <p className="mt-3 text-sm text-slate">Text us and a person on our team will reply.</p>
        <p className="landing-wordmark mt-4 text-2xl">{landing.textNumber}</p>
        <a
          href={landing.textHref}
          className="mt-5 flex h-12 items-center justify-center rounded-xl bg-lime text-sm font-semibold text-ink hover:bg-lime-deep"
        >
          Send a text
        </a>
        <button type="button" popoverTarget="talk-to-a-human" popoverTargetAction="hide" className="mt-2 min-h-11 text-sm text-slate hover:underline">
          Close
        </button>
      </div>
    </div>
  );
}
