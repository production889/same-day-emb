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
    <div className="mx-auto max-w-4xl px-5 py-12 md:px-8">
      <Link href="/admin/customers" className="text-sm font-semibold text-lime hover:underline">
        Back to customers
      </Link>
      <h1 className="display-type mt-3 text-title">Import customer files</h1>
      <p className="mt-3 text-slate">
        Choose the folder that holds <span className="font-semibold text-foreground">{MATCHES_FILE}</span> and the customer folders. Only rows marked
        Sure are imported. You see a preview first, and nothing is saved until you press Import. Customers are not contacted.
      </p>
      <FolderImport />
    </div>
    </AdminShell>
  );
}
