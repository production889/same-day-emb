import type { Metadata } from "next";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { startProjectHref } from "@/config/site";

export const metadata: Metadata = { title: "Sign in" };

/**
 * Deliberately not a login form. Phase 1 has no accounts, and a fake sign-in
 * that "works" would train people to type credentials into a prototype.
 */
export default function SignInPage() {
  return (
    <div className="mx-auto max-w-2xl px-5 py-24 md:px-8 md:py-32">
      <h1 className="display-type text-title">Accounts aren&apos;t open yet</h1>
      <p className="mt-6 text-lg leading-relaxed text-slate">
        Customer accounts, with project status, approvals, and delivery tracking, are planned. This prototype
        doesn&apos;t have sign-in, so there is nowhere to enter a password here.
      </p>
      <Link href={startProjectHref} className={`${buttonVariants({ size: "xl" })} mt-10`}>
        Start a Project
      </Link>
    </div>
  );
}
