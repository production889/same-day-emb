import type { Metadata } from "next";
import Link from "next/link";

import { MATCHES_FILE } from "@/domain/customer-import";
import { requireAdmin } from "@/server/auth";

import { FolderImport } from "./folder-import";
import { AdminShell } from "../../admin-shell";

export const metadata: Metadata = { title: "Import customer files" };
export const dynamic = "force-dynamic";

export default async function ImportPage() {
  await requireAdmin();
  return (
    <AdminShell active="customers">
    <div className="mx-auto max-w-4xl px-5 py-8 md:px-8 lg:py-10">
      <Link href="/admin/customers" className="text-sm font-medium text-slate hover:text-foreground">
        ← Back to customers
      </Link>
      <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">Import customer files</h1>
      <p className="mt-1 text-sm text-slate">
        Choose the folder that holds <span className="font-semibold text-foreground">{MATCHES_FILE}</span> and the customer folders. Only rows marked
        Sure are imported. You see a preview first, and nothing is saved until you press Import. Customers are not contacted.
      </p>
      <FolderImport />
    </div>
    </AdminShell>
  );
}
