import { Hero } from "@/components/home/hero";
import { Businesses, ClosingCta, HowItWorks, Network, Services } from "@/components/home/sections";

export default function HomePage() {
  return (
    <>
      <Hero />
      <HowItWorks />
      <Services />
      <Network />
      <Businesses />
      <ClosingCta />
    </>
  );
}
