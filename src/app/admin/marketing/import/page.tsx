import type { Metadata } from "next";
import Link from "next/link";

import { requireMarketing } from "@/server/auth";

import { AdminShell } from "../../admin-shell";
import { ImportForm } from "./import-form";

export const metadata: Metadata = { title: "Import videos" };
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  await requireMarketing();
  return (
    <AdminShell active="marketing">
      <div className="mx-auto max-w-3xl px-5 py-8 md:px-8 lg:py-10">
        <Link href="/admin/marketing" className="text-sm font-medium text-slate hover:text-foreground">
          ← Marketing
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">Import from the sheet</h1>
        <ol className="mt-4 flex list-decimal flex-col gap-1.5 pl-5 text-sm text-slate">
          <li>Open the Content Planner tab in Google Sheets.</li>
          <li>Choose File, Download, Comma Separated Values (.csv).</li>
          <li>Pick that file here. Do the same for each planner tab.</li>
        </ol>
        <p className="mt-3 text-sm text-slate">Videos already here are left as they are, so it is safe to import the same tab again.</p>
        <ImportForm />
      </div>
    </AdminShell>
  );
}
