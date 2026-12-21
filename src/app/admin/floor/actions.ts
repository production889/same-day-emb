"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { safeBackLink, withParam } from "@/domain/back-link";
import { requireStaff } from "@/server/auth";
import { finishJob, startJob } from "@/server/production-db";

const jobId = z.uuid();

/** Start on the floor. Anyone signed in; production staff only on their own jobs or ones nobody has. */
export async function startJobAction(formData: FormData): Promise<void> {
  await requireStaff();
  const back = safeBackLink(formData.get("back"), "/admin/floor");
  const id = jobId.safeParse(formData.get("jobId"));
  if (!id.success) redirect(withParam(back, "notice", "not-found"));
  redirect(withParam(back, "notice", await startJob(id.data)));
}

/** Done on the floor. */
export async function finishJobAction(formData: FormData): Promise<void> {
  await requireStaff();
  const back = safeBackLink(formData.get("back"), "/admin/floor");
  const id = jobId.safeParse(formData.get("jobId"));
  if (!id.success) redirect(withParam(back, "notice", "not-found"));
  redirect(withParam(back, "notice", await finishJob(id.data)));
}
