import type { Metadata } from "next";
import Link from "next/link";

import { isMonth } from "@/domain/marketing";
import { businessToday } from "@/domain/pricing";
import { requireMarketing } from "@/server/auth";

import { assignableNames } from "@/server/marketing-db";

import { AdminShell } from "../../admin-shell";
import { VideoForm } from "../video-form";

export const metadata: Metadata = { title: "New video" };
export const dynamic = "force-dynamic";

export default async function NewVideoPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireMarketing();
  const { month } = await searchParams;
  const today = businessToday();
  return (
    <AdminShell active="marketing">
      <div className="mx-auto max-w-3xl px-5 py-8 md:px-8 lg:py-10">
        <Link href="/admin/marketing" className="text-sm font-medium text-slate hover:text-foreground">
          ← Marketing
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight md:text-3xl">New video</h1>
        <VideoForm
          id={null}
          today={today}
          names={await assignableNames()}
          video={{ title: "", link: null, status: "not-started", month: month && isMonth(month) ? month : today.slice(0, 7), postedOn: null, due: null, assignedTo: null, styles: [], people: [], platforms: [], caption: null, onScreen: null }}
        />
      </div>
    </AdminShell>
  );
}
