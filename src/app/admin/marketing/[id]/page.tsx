import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { monthOf, timeInStage } from "@/domain/marketing";
import { businessToday } from "@/domain/pricing";
import { requireMarketing } from "@/server/auth";
import { assignableNames, getVideo } from "@/server/marketing-db";

import { AdminShell } from "../../admin-shell";
import { timestamp } from "../../format";
import { deleteVideoAction } from "../actions";
import { VideoForm } from "../video-form";

export const metadata: Metadata = { title: "Video" };
export const dynamic = "force-dynamic";

export default async function VideoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string }> }) {
  await requireMarketing();
  const id = z.uuid().safeParse((await params).id);
  const video = id.success ? await getVideo(id.data) : null;
  if (video === null) notFound();
  const { error } = await searchParams;

  return (
    <AdminShell active="marketing">
      <div className="mx-auto max-w-3xl px-5 py-8 md:px-8 lg:py-10">
        <Link href={`/admin/marketing?month=${monthOf(video) ?? "older"}`} className="text-sm font-medium text-slate hover:text-foreground">
          ← Marketing
        </Link>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight break-words md:text-3xl">{video.title}</h1>
        <p className="mt-2 text-sm text-slate">
          {[timeInStage(video), `Last changed by ${video.updatedBy}, ${timestamp(video.updatedAt)}`].filter(Boolean).join(" · ")}
        </p>
        <VideoForm key={video.updatedAt} id={video.id} video={video} today={businessToday()} names={await assignableNames()} />
        <form action={deleteVideoAction} className="mt-10 flex flex-wrap items-center gap-4 border-t border-line pt-6">
          <input type="hidden" name="id" value={video.id} />
          <label className="flex min-h-10 items-center gap-2 text-sm">
            <input type="checkbox" name="confirm" value="yes" className="size-4 accent-lime" />
            Yes, delete this video from the list
          </label>
          <Button type="submit" size="md" variant="destructive">
            Delete
          </Button>
          {error === "confirm" ? (
            <p role="alert" className="text-sm font-semibold text-danger">
              Tick the box first.
            </p>
          ) : null}
        </form>
      </div>
    </AdminShell>
  );
}
