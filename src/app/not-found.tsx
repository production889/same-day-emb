import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-24 md:px-8 md:py-32">
      <h1 className="display-type text-title">That page doesn&apos;t exist</h1>
      <p className="mt-6 text-lg leading-relaxed text-slate">
        The link may be out of date, or the page hasn&apos;t been built yet.
      </p>
      <Link href="/" className={`${buttonVariants({ size: "xl" })} mt-10`}>
        Go to the homepage
      </Link>
    </div>
  );
}
