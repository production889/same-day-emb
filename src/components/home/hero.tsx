import { StitchUnderline } from "@/components/brand/stitch";
import { site } from "@/config/site";
import { IntakeChat } from "@/features/intake/components/intake-chat";

export function Hero() {
  const [question, answer] = site.headline;

  return (
    <section id="start" aria-labelledby="hero-heading" className="relative">
      <div className="mx-auto max-w-6xl px-5 pt-14 pb-20 md:px-8 md:pt-24 md:pb-28">
        <p className="text-sm font-semibold tracking-[0.18em] text-lime uppercase">{site.eyebrow}</p>

        <h1 id="hero-heading" className="display-type mt-6 text-display max-sm:font-stretch-normal">
          <span className="block">{question}</span>
          <span className="relative block w-fit">
            {answer}
            <StitchUnderline className="absolute inset-x-0 -bottom-[0.16em]" />
          </span>
        </h1>
        <p className="mt-9 max-w-xl text-lg leading-relaxed text-slate md:mt-11 md:text-xl">{site.supporting}</p>

        <div className="mt-12 md:mt-16">
          <IntakeChat />
        </div>

        <p className="mt-5 max-w-2xl text-sm leading-relaxed text-slate">
          Every request is reviewed by a person. We confirm what&apos;s possible, the price, and the delivery
          date before we commit to anything.
        </p>
      </div>
    </section>
  );
}
